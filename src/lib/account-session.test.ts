import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** `account.ts` over the real Supabase client: which answers of the auth server end a session. */

const API = "http://supabase.test";
const AUTH_KEY = "geolarium:auth";
let storage: Map<string, string>;

/** Opens a page signed in with a lapsed token, and lets the client try (and retry) to renew it. */
async function openLapsed(token: () => Response | Promise<Response>) {
  const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString("base64url");
  const access_token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: "ana", exp: 1 })}.c2ln`;
  const session = { access_token, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 1, user: { id: "ana", email: "ana@example.com" } };
  storage.set(AUTH_KEY, JSON.stringify(session));
  storage.set("geolarium:signed-in", "true");
  vi.stubGlobal("fetch", async (input: string) => {
    if (String(input).startsWith(`${API}/auth/v1/token`)) return token();
    return new Response(JSON.stringify({ message: "JWT expired" }), { status: 401 });
  });
  vi.resetModules();
  const account = await import("./account");
  account.resumeAccount();
  await import("@supabase/supabase-js");
  await vi.advanceTimersByTimeAsync(70_000);
  return account;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", API);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "key");
  storage = new Map();
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  };
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("localStorage", localStorage);
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { localStorage, document, location: { href: "http://site.test/" } }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Asks for a sign-in code. Returns the result and what the auth server was sent. */
async function requestCode(answer: Response, token?: string) {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return answer;
  });
  vi.resetModules();
  const { sendCode } = await import("./account");
  return { result: await sendCode("ana@example.com", token), sent };
}

it("asks for a code with the token of the challenge", async () => {
  const { result, sent } = await requestCode(json(200, {}), "token");
  expect(result).toBe("sent");
  expect(sent).toMatchObject([{ email: "ana@example.com", gotrue_meta_security: { captcha_token: "token" } }]);
});

it("asks for a code without a token on a site with no challenge", async () => {
  const { result, sent } = await requestCode(json(200, {}));
  expect(result).toBe("sent");
  expect(JSON.stringify(sent)).not.toContain("captcha_token\":\"");
});

it.each([
  ["unverified", "captcha_failed", 400],
  ["failed", "over_email_send_rate_limit", 429],
  ["failed", "email_address_invalid", 400],
])("reports a request for a code as %s on %s", async (result, error_code, status) => {
  expect((await requestCode(json(status, { error_code, msg: "No" }), "token")).result).toBe(result);
});

it("ends a session the auth server refuses to renew", async () => {
  const account = await openLapsed(() => json(400, { error_code: "refresh_token_not_found", msg: "Not found" }));
  expect(account.currentAccount()).toEqual({ status: "signed-out", ended: true });
  expect(storage.has(AUTH_KEY)).toBe(false);
});

it.each([
  ["there is no network", () => Promise.reject(new TypeError("Failed to fetch"))],
  ["there were too many requests", () => json(429, { error_code: "over_request_rate_limit", msg: "Slow down" })],
  ["the project is paused", () => json(540, { message: "Project paused" })],
  ["a gateway answered with a page", () => new Response("<h1>Forbidden</h1>", { status: 403, headers: { "Content-Type": "text/html" } })],
])("keeps the session when %s", async (_, token) => {
  const account = await openLapsed(token);
  expect(account.currentAccount()).toMatchObject({ status: "signed-in", failed: "offline" });
  expect(storage.has(AUTH_KEY)).toBe(true);
});

/** A session as the auth server hands it out, good for an hour unless `expired`. */
function sessionOf(id: string, expired = false) {
  const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString("base64url");
  const expires_at = expired ? 1 : Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: id, exp: expires_at })}.c2ln`;
  return { access_token, refresh_token: `refresh-${id}`, token_type: "bearer", expires_in: 3600, expires_at, user: { id, email: `${id}@example.com` } };
}

describe("signing out with no network while the client still tries to renew the session", () => {
  /** Settles the renewal of Ana's session, asked before she signed out. */
  let answerRenewal: (response: Response | Error) => void;
  /** Which player each request was signed as, by address. */
  let sent: { path: string; as: string | null }[];
  const navigator = { onLine: true };
  /** Who the next code signs in. */
  let next: string;

  /** Ana's page, with her token lapsed and its renewal hanging. */
  async function openAna() {
    storage.set(AUTH_KEY, JSON.stringify(sessionOf("ana", true)));
    storage.set("geolarium:signed-in", "true");
    sent = [];
    next = "bob";
    navigator.onLine = false;
    vi.stubGlobal("navigator", navigator);
    const renewal = new Promise<Response>((resolve, reject) => {
      answerRenewal = (r) => (r instanceof Error ? reject(r) : resolve(r));
    });
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
      const path = String(input).slice(API.length).split("?")[0];
      const token = new Headers(init.headers).get("Authorization")?.split(".")[1];
      const as = token ? JSON.parse(Buffer.from(token, "base64url").toString()).sub : null;
      sent.push({ path, as });
      if (path === "/auth/v1/token") return (await renewal).clone();
      if (path === "/auth/v1/verify") return json(200, sessionOf(next));
      if (path === "/auth/v1/user") return json(200, sessionOf(as).user);
      if (path === "/auth/v1/logout") return new Response(null, { status: 204 });
      if (path === "/rest/v1/rpc/account_exists") return json(200, true as never);
      if (path === "/rest/v1/rpc/pull_progress") return json(200, { events: [], rounds: [], cursor: 0, total: 0, profile: null });
      return json(200, null as never);
    });
    vi.resetModules();
    const account = await import("./account");
    account.resumeAccount();
    await import("@supabase/supabase-js");
    await vi.advanceTimersByTimeAsync(1_000);
    return account;
  }

  const stored = () => JSON.parse(storage.get(AUTH_KEY) ?? "null")?.user.id ?? null;

  it("forgets the session at once", async () => {
    const account = await openAna();
    void account.signOut();
    await vi.advanceTimersByTimeAsync(0);
    expect(account.currentAccount()).toEqual({ status: "signed-out", ended: false });
    expect(stored()).toBe(null);
  });

  it.each([
    ["fails", () => new TypeError("Failed to fetch")],
    ["is refused", () => json(400, { error_code: "refresh_token_not_found", msg: "Not found" })],
    ["comes through", () => json(200, { ...sessionOf("ana"), refresh_token: "rotated" })],
  ])("leaves the next sign-in alone when the renewal %s", async (_, answer) => {
    const account = await openAna();
    void account.signOut();
    await vi.advanceTimersByTimeAsync(0);

    navigator.onLine = true;
    expect(await account.verifyCode("bob@example.com", "123456")).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    // The sync of the new player does not wait for the one left behind.
    expect(account.currentAccount()).toMatchObject({ status: "signed-in", email: "bob@example.com", failed: false, lastSync: expect.any(Number) });

    answerRenewal(answer());
    await vi.advanceTimersByTimeAsync(70_000);
    expect(account.currentAccount()).toMatchObject({ status: "signed-in", email: "bob@example.com" });
    expect(stored()).toBe("bob");
    const signIn = sent.findIndex(({ path }) => path === "/auth/v1/verify");
    expect(sent.slice(signIn + 1).filter(({ path, as }) => path.startsWith("/rest") && as !== "bob")).toEqual([]);
  });

  it("leaves the same player's next sign-in alone when the renewal is refused", async () => {
    const account = await openAna();
    void account.signOut();
    await vi.advanceTimersByTimeAsync(0);
    navigator.onLine = true;
    next = "ana";
    expect(await account.verifyCode("ana@example.com", "123456")).toBe(true);
    answerRenewal(json(400, { error_code: "refresh_token_not_found", msg: "Not found" }));
    await vi.advanceTimersByTimeAsync(70_000);
    expect(account.currentAccount()).toMatchObject({ status: "signed-in", email: "ana@example.com", failed: false });
    expect(stored()).toBe("ana");
  });

  it("gives no token of the last player to a request still waiting for one", async () => {
    const account = await openAna();
    const token = account.accessToken().catch((error) => error);
    void account.signOut();
    await vi.advanceTimersByTimeAsync(0);
    navigator.onLine = true;
    await account.verifyCode("bob@example.com", "123456");
    answerRenewal(json(200, sessionOf("ana")));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await token).toBeInstanceOf(account.SessionUnreachable);
  });

  it("leaves no timer of the last player's client behind", async () => {
    const account = await openAna();
    storage.delete(AUTH_KEY);
    storage.delete("geolarium:signed-in");
    window.dispatchEvent(Object.assign(new Event("storage"), { key: "geolarium:signed-in" }));
    answerRenewal(json(400, { error_code: "refresh_token_not_found", msg: "Not found" }));
    await vi.advanceTimersByTimeAsync(70_000);
    expect(account.currentAccount().status).toBe("signed-out");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves alone the account another tab signed in to", async () => {
    const account = await openAna();
    storage.set(AUTH_KEY, JSON.stringify(sessionOf("bob")));
    window.dispatchEvent(Object.assign(new Event("storage"), { key: "geolarium:signed-in" }));

    answerRenewal(json(400, { error_code: "refresh_token_not_found", msg: "Not found" }));
    await vi.advanceTimersByTimeAsync(70_000);
    expect(account.currentAccount()).toMatchObject({ status: "signed-in", email: "bob@example.com", failed: false });
    expect(stored()).toBe("bob");
  });

  it("still tells the server when there is a network", async () => {
    const account = await openAna();
    answerRenewal(json(200, sessionOf("ana")));
    navigator.onLine = true;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(stored()).toBe("ana");

    await account.signOut();
    expect(stored()).toBe(null);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.at(-1)).toEqual({ path: "/auth/v1/logout", as: "ana" });
  });
});
