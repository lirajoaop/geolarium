import { afterEach, beforeEach, expect, it, vi } from "vitest";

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
