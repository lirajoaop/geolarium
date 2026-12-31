import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PathDay } from "@/engine/path-days";

const SIGNED_IN_KEY = "geolarium:signed-in";
const AUTH_KEY = "geolarium:auth";
const PROGRESS_KEY = "geolarium:progress";
const PROFILE_KEY = "geolarium:profile";

type Failure = { name?: string; status?: number; code?: string } | null;
type Listener = (event: string) => void;

const REFUSED: Failure = { name: "AuthApiError", status: 400, code: "refresh_token_not_found" };
const BAD_TOKEN: Failure = { name: "AuthApiError", status: 403, code: "bad_jwt" };
const NO_SESSION: Failure = { name: "AuthSessionMissingError", status: 400 };
const NO_USER: Failure = { name: "AuthApiError", status: 403, code: "user_not_found" };
const NO_NETWORK: Failure = { name: "AuthRetryableFetchError", status: 0 };

/** The auth server and the database, as the Supabase client shows them. */
const server = vi.hoisted(() => ({
  user: null as unknown,
  refresh: null as unknown,
  database: null as unknown,
  /** How the database refuses what it is sent, while it can still be read. */
  refusal: null as unknown,
  /** Accounts the server has erased. */
  erased: [] as string[],
  loads: true,
  /** How long the database takes over each request. */
  takes: 0,
  /** The auth server answers once this settles. */
  answers: Promise.resolve() as Promise<void>,
  /** The database answers a request to erase an account once this settles. */
  erases: Promise.resolve() as Promise<void>,
  calls: [] as string[],
  events: [] as unknown[],
  /** Rows only a full read reaches. */
  late: [] as unknown[],
  /** The profile of each account; null on a database from before profiles. */
  profiles: {} as Record<string, unknown> | null,
  /** The daily climbs in each account's history; null on a database from before them. */
  climbs: {} as Record<string, { day: number; round: unknown }[]> | null,
  /** Whether a read since a cursor misses the climbs, as one from before the climb would have. */
  climbsMissed: false,
  /** How the database refuses a profile, while it takes everything else. */
  profileRefusal: null as unknown,
  onPush: (): void => {},
  onPushProfile: (): void => {},
  onAsk: (): unknown => null,
  listeners: [] as ((event: string) => void)[],
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: (_url: string, _key: string, { auth: { storage } }: { auth: { storage: Storage } }) => {
    if (!server.loads) throw new Error("offline");
    return {
      auth: {
        onAuthStateChange: (listener: Listener) => server.listeners.push(listener),
        getUser: async () => {
          server.calls.push("getUser");
          await server.answers;
          return { error: server.user };
        },
        getSession: async () => ({ data: { session: JSON.parse(storage.getItem("geolarium:auth") ?? "null") } }),
        refreshSession: async () => {
          server.calls.push("refresh");
          return { data: { session: server.refresh ? null : { access_token: "new" } }, error: server.refresh };
        },
        verifyOtp: async ({ email }: { email: string }) => {
          const user = { id: email.split("@")[0], email };
          storage.setItem("geolarium:auth", JSON.stringify({ user, access_token: "fresh" }));
          return { data: { user }, error: null };
        },
        signOut: async () => {
          server.calls.push("signOut");
          storage.removeItem("geolarium:auth");
          server.listeners.forEach((listener) => listener("SIGNED_OUT"));
          return { error: null };
        },
        initialize: async () => ({ error: null }),
        dispose: async () => {},
      },
      rpc: async (
        name: string,
        args: {
          account?: string;
          events?: unknown[];
          rounds?: { mode: string; day: number; round: unknown }[];
          since?: number | null;
          owner?: string;
          profile?: unknown;
          only_if_none?: boolean;
        } = {},
      ) => {
        server.calls.push(name);
        const caller = JSON.parse(storage.getItem("geolarium:auth") ?? "null")?.user.id;
        if (server.takes) await new Promise((resolve) => setTimeout(resolve, server.takes));
        if (name === "delete_account") await server.erases;
        if (name === "account_exists") {
          const reply = { data: !server.erased.includes(args.account!), error: server.database };
          server.onAsk();
          return reply;
        }
        if (name === "pull_progress") {
          const all = args.since === null;
          const events = all ? server.events : server.events.filter((e) => !server.late.includes(e));
          const profile = server.profiles && { profile: server.profiles[caller] ?? null };
          const history = server.climbs?.[caller] ?? [];
          const climbs = server.climbs && { climbs: { rounds: all || !server.climbsMissed ? history : [], total: history.length } };
          return { data: { events, rounds: [], cursor: 0, total: server.events.length, ...profile, ...climbs }, error: server.database };
        }
        if (name === "push_profile") {
          const { profiles } = server;
          const missing = !profiles && { code: "PGRST202", message: "no such function" };
          const notTheirs = caller !== args.owner && { code: "42501", message: "row-level security" };
          const error = server.database ?? server.profileRefusal ?? (missing || notTheirs || null);
          if (error) return { data: null, error };
          if (!args.only_if_none || !profiles![caller]) profiles![caller] = args.profile;
          const data = profiles![caller];
          server.onPushProfile();
          return { data, error };
        }
        const climbs = (args.rounds ?? []).filter(({ mode }) => mode === "path");
        const unknownMode = climbs.length > 0 && !server.climbs && { code: "23514", message: "daily_rounds_mode_check" };
        const error = server.database ?? server.refusal ?? (unknownMode || null);
        if (!error) server.events.push(...(args.events ?? []));
        if (!error && climbs.length) {
          const history = (server.climbs![caller] ??= []);
          for (const { day, round } of climbs) if (!history.some((climb) => climb.day === day)) history.push({ day, round });
        }
        server.onPush();
        return { error };
      },
    };
  },
}));

let storage: Map<string, string>;
let page: EventTarget & { visibilityState: string };
let screen: EventTarget;

/** Another tab of this browser wrote to localStorage. */
function otherTab(changes: Record<string, unknown>) {
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) storage.delete(key);
    else storage.set(key, JSON.stringify(value));
  }
  for (const key of Object.keys(changes)) screen.dispatchEvent(Object.assign(new Event("storage"), { key }));
}

const answer = { kind: "answer", id: "e1", at: 1, day: 1, countryId: "BRA", facet: "flag", origin: "practice", correct: true };

const signedInAs = (id: string) => ({
  [AUTH_KEY]: { user: { id, email: `${id}@example.com` }, access_token: "old" },
  [SIGNED_IN_KEY]: true,
});

const climb = (answers = 5) => ({
  prompts: ["q1", "q2", "q3", "q4", "q5"],
  answers: ["ARG", "FRA", "JPN", "EGY", "USA"].slice(0, answers),
  bands: [5, 4, null, 2, 1].slice(0, answers),
});

/** Loads the module as a page does, over what this browser has stored. */
async function open(stored: Record<string, unknown> = {}) {
  for (const [key, value] of Object.entries(stored)) storage.set(key, JSON.stringify(value));
  vi.resetModules();
  const account = await import("./account");
  const { readProgress, updateProgress } = await import("./store");
  const { readProfile, updateProfile } = await import("./profile");
  const { readPathDays, updatePathDays } = await import("./path-store");
  const { appendEvent } = await import("@/engine/progress");
  const { titleStates } = await import("@/engine/titles");
  const { climbedDays } = await import("@/engine/path-days");
  account.resumeAccount();
  await settle();
  return {
    ...account,
    events: () => readProgress().events.map((e) => e.id),
    nickname: () => readProfile().nickname,
    climbs: () => Object.keys(readPathDays().days).map(Number),
    /** Whether the player has the title of a week in a row. */
    hasWeekTitle: () =>
      titleStates(readProgress(), climbedDays(readPathDays()), [], () => false).some(({ title, earned }) => earned && title.id === "onTheRoad"),
    /** Finishes the climb of a day on this device, or leaves it after `answers`. */
    climb: (day: number, answers = 5, more: Partial<PathDay> = {}) =>
      updatePathDays((saved) => ({ ...saved, days: { ...saved.days, [day]: { ...climb(answers), flown: answers, ...more } } })),
    /** Chooses a nickname, as the profile page does. */
    rename: (nickname: string | null) => updateProfile((p) => ({ ...p, nickname })),
    play: (times = 1) =>
      updateProgress((p) => {
        for (let i = 1; i <= times; i++) p = appendEvent(p, { ...answer, id: `e${i}` } as never);
        return p;
      }),
  };
}

/** Lets the sync that is on the way finish. */
const settle = () => vi.advanceTimersByTimeAsync(3_000);

beforeEach(() => {
  Object.assign(server, { user: null, refresh: null, database: null, refusal: null, erased: [], loads: true, takes: 0, answers: Promise.resolve(), erases: Promise.resolve(), calls: [], events: [], late: [], profiles: {}, climbs: {}, climbsMissed: false, profileRefusal: null, onPush: () => {}, onPushProfile: () => {}, onAsk: () => {}, listeners: [] });
  vi.useFakeTimers();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "key");
  storage = new Map();
  page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  screen = new EventTarget();
  vi.stubGlobal("document", page);
  vi.stubGlobal("window", screen);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const signedIn = { status: "signed-in", failed: false, syncing: false };
const offline = { status: "signed-in", failed: "offline", syncing: false };
const ended = { status: "signed-out", ended: true };

describe("a session that ended", () => {
  it.each([
    ["was revoked", NO_SESSION],
    ["lost its account", NO_USER],
  ])("signs this browser out when it %s, and keeps the progress", async (_, failure) => {
    const app = await open(signedInAs("ana"));
    app.play();
    await settle();
    expect(app.currentAccount()).toMatchObject(signedIn);

    server.user = failure;
    screen.dispatchEvent(new Event("focus"));
    await settle();
    expect(app.currentAccount()).toEqual(ended);
    expect(storage.has(SIGNED_IN_KEY)).toBe(false);
    expect(storage.has(AUTH_KEY)).toBe(false);
    expect(app.events()).toEqual(["e1"]);
  });

  it("is noticed when the database refuses an answer, without waiting for the player to come back", async () => {
    const app = await open(signedInAs("ana"));
    server.user = NO_USER;
    server.database = { code: "23503" };
    app.play();
    await settle();
    expect(app.currentAccount()).toEqual(ended);
  });

  it("is noticed when the token lapsed and cannot be renewed", async () => {
    server.user = BAD_TOKEN;
    server.refresh = REFUSED;
    const app = await open(signedInAs("ana"));
    expect(app.currentAccount()).toEqual(ended);
  });

  it("is noticed when the client gives up on it by itself", async () => {
    const app = await open(signedInAs("ana"));
    storage.delete(AUTH_KEY);
    server.listeners.forEach((listener) => listener("SIGNED_OUT"));
    expect(app.currentAccount()).toEqual(ended);
  });
});

describe("a session that could not be checked", () => {
  it.each([
    ["there is no network", NO_NETWORK],
    ["there is no network for the new token either", BAD_TOKEN],
  ])("stays when %s", async (_, failure) => {
    server.user = failure;
    server.refresh = NO_NETWORK;
    const app = await open(signedInAs("ana"));
    expect(app.currentAccount()).toMatchObject({ ...offline, email: "ana@example.com" });
    expect(storage.has(SIGNED_IN_KEY)).toBe(true);

    server.user = null;
    server.refresh = null;
    screen.dispatchEvent(new Event("online"));
    await settle();
    expect(app.currentAccount()).toMatchObject(signedIn);
  });

  it("stays when the client could not even be downloaded", async () => {
    server.loads = false;
    const app = await open(signedInAs("ana"));
    expect(app.currentAccount()).toMatchObject(offline);

    server.loads = true;
    screen.dispatchEvent(new Event("online"));
    await settle();
    expect(app.currentAccount()).toMatchObject(signedIn);
  });

  it("stays when only the database fails", async () => {
    const app = await open(signedInAs("ana"));
    server.database = { code: "54000" };
    app.play();
    await settle();
    expect(app.currentAccount()).toMatchObject(offline);
  });

  it("is tried again by itself, less and less often", async () => {
    server.database = { code: "57014" };
    await open(signedInAs("ana"));
    const triedIn = async (ms: number) => {
      server.calls = [];
      await vi.advanceTimersByTimeAsync(ms);
      // Each failed try asks once whether the session is what failed.
      return server.calls.filter((call) => call === "getUser").length;
    };
    expect(await triedIn(10_000)).toBe(1);
    expect(await triedIn(10_000)).toBe(0);
    expect(await triedIn(10_000)).toBe(1);
    // At most every five minutes, however long the outage.
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(await triedIn(30 * 60_000)).toBe(6);
  });

  it("recovers without the player doing anything, and forgets how long it had waited", async () => {
    server.database = { code: "57014" };
    const app = await open(signedInAs("ana"));
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    server.database = null;
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(app.currentAccount()).toMatchObject(signedIn);

    server.calls = [];
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(server.calls).toEqual([]);

    server.database = { code: "57014" };
    app.play();
    await settle();
    expect(app.currentAccount()).toMatchObject(offline);
    server.database = null;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(app.currentAccount()).toMatchObject(signedIn);
  });

  describe("while the browser has no network", () => {
    const network = { onLine: false };
    let giveUp: () => void;
    beforeEach(() => {
      network.onLine = false;
      vi.stubGlobal("navigator", network);
      // The client keeps trying for half a minute.
      server.user = NO_NETWORK;
      server.answers = new Promise((resolve) => (giveUp = resolve));
    });

    it("says so at once, and syncs when the network is back", async () => {
      const app = await open(signedInAs("ana"));
      expect(app.currentAccount()).toMatchObject(offline);

      server.user = null;
      network.onLine = true;
      giveUp();
      screen.dispatchEvent(new Event("online"));
      await settle();
      expect(app.currentAccount()).toMatchObject(signedIn);
    });

    it("says so as soon as it drops, even with a sync on the way", async () => {
      network.onLine = true;
      const app = await open(signedInAs("ana"));
      expect(app.currentAccount()).toMatchObject({ syncing: true });
      network.onLine = false;
      screen.dispatchEvent(new Event("offline"));
      expect(app.currentAccount()).toMatchObject(offline);
    });

    it("goes on saying so when the player answers something after a good sync", async () => {
      server.user = null;
      server.answers = Promise.resolve();
      network.onLine = true;
      const app = await open(signedInAs("ana"));
      expect(app.currentAccount()).toMatchObject(signedIn);

      network.onLine = false;
      server.takes = 5_000;
      server.database = NO_NETWORK;
      app.play();
      await settle();
      expect(app.currentAccount()).toMatchObject(offline);
    });

    it("does not take a sign-out for an expired session when the sync on the way fails after it", async () => {
      const app = await open(signedInAs("ana"));
      void app.signOut();
      await settle();
      server.user = NO_SESSION;
      giveUp();
      await settle();
      expect(app.currentAccount()).toEqual({ status: "signed-out", ended: false });
    });

    it("signs out without waiting for the server", async () => {
      const app = await open(signedInAs("ana"));
      void app.signOut();
      await settle();
      expect(app.currentAccount()).toEqual({ status: "signed-out", ended: false });
    });
  });

  describe("while the server does not answer", () => {
    let answer: () => void;
    beforeEach(() => {
      server.answers = new Promise((resolve) => (answer = resolve));
    });

    it("says so in seconds, and syncs if the answer comes after all", async () => {
      const app = await open(signedInAs("ana"));
      expect(app.currentAccount()).toMatchObject({ syncing: true });
      await vi.advanceTimersByTimeAsync(6_000);
      expect(app.currentAccount()).toMatchObject(offline);

      answer();
      await settle();
      expect(app.currentAccount()).toMatchObject(signedIn);
    });

    it("signs out in seconds, giving the last sync only that long", async () => {
      const app = await open(signedInAs("ana"));
      void app.signOut();
      await vi.advanceTimersByTimeAsync(3_000);
      expect(app.currentAccount()).toMatchObject({ status: "signed-in" });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(app.currentAccount()).toEqual({ status: "signed-out", ended: false });
      expect(storage.has(AUTH_KEY)).toBe(false);
      answer();
      await settle();
      expect(app.currentAccount()).toEqual({ status: "signed-out", ended: false });
    });
  });

  it("does not take a long sync for silence while the server keeps answering", async () => {
    const app = await open(signedInAs("ana"));
    server.takes = 5_000;
    app.play(1_200);
    // Three batches and a read, five seconds each.
    await vi.advanceTimersByTimeAsync(3_000);
    for (let second = 0; second < 16; second++) {
      expect(app.currentAccount()).toMatchObject({ syncing: true, failed: false });
      await vi.advanceTimersByTimeAsync(1_000);
    }
    await vi.advanceTimersByTimeAsync(10_000);
    expect(app.currentAccount()).toMatchObject(signedIn);
    expect(server.events).toHaveLength(1_200);
  });

  it("goes on with a new token when only the token was refused", async () => {
    server.user = BAD_TOKEN;
    const app = await open(signedInAs("ana"));
    expect(app.currentAccount()).toMatchObject(signedIn);
  });

  it("takes the token another tab renewed first", async () => {
    server.refresh = { name: "AuthRefreshDiscardedError", status: 409 };
    const app = await open(signedInAs("ana"));
    await expect(app.refreshedAccessToken()).resolves.toBe("old");
    expect(app.currentAccount()).toMatchObject(signedIn);
  });
});

describe("a push the server refuses", () => {
  const elsewhere = { ...answer, id: "elsewhere", countryId: "ARG" };

  it("does not keep this device from receiving, and goes up once there is room", async () => {
    const app = await open(signedInAs("ana"));
    server.refusal = { code: "54000", message: "progress quota exceeded" };
    server.events.push(elsewhere);
    app.play();
    await settle();
    expect(app.events().sort()).toEqual(["e1", "elsewhere"]);
    expect(app.currentAccount()).toMatchObject({ status: "signed-in", failed: "refused", syncing: false });

    server.refusal = null;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(app.currentAccount()).toMatchObject(signedIn);
    expect(server.events).toHaveLength(2);
  });

  it("is tried again no more often than any other failure", async () => {
    server.refusal = { code: "54000", message: "progress quota exceeded" };
    const app = await open(signedInAs("ana"));
    app.play();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    server.calls = [];
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(server.calls.filter((call) => call === "push_progress")).toHaveLength(6);
  });

  it("still ends the sign-in when the account is what is gone", async () => {
    const app = await open(signedInAs("ana"));
    server.refusal = { code: "23503", message: "no such user" };
    server.user = NO_USER;
    app.play();
    await settle();
    expect(app.currentAccount()).toEqual(ended);
    expect(app.events()).toEqual(["e1"]);
  });

  it("is told apart from a network failure", async () => {
    const app = await open(signedInAs("ana"));
    server.refusal = { code: "", message: "TypeError: Failed to fetch" };
    app.play();
    await settle();
    expect(app.currentAccount()).toMatchObject(offline);
  });
});

describe("another tab", () => {
  it("signing out signs this one out", async () => {
    const app = await open(signedInAs("ana"));
    otherTab({ [AUTH_KEY]: null, [SIGNED_IN_KEY]: null });
    expect(app.currentAccount()).toEqual(ended);
    const calls = server.calls.length;
    app.play();
    await settle();
    expect(server.calls).toHaveLength(calls);
  });

  it("signing in signs this one in", async () => {
    const app = await open();
    expect(app.currentAccount()).toEqual({ status: "signed-out" });
    otherTab(signedInAs("ana"));
    await settle();
    expect(app.currentAccount()).toMatchObject({ ...signedIn, email: "ana@example.com" });
  });

  it("changing account is followed even when only the session changes", async () => {
    const app = await open(signedInAs("ana"));
    otherTab({ [AUTH_KEY]: signedInAs("bia")[AUTH_KEY] });
    expect(app.currentAccount()).toMatchObject({ status: "signed-in", email: "bia@example.com" });
  });

  it("renewing the session changes nothing here", async () => {
    const app = await open(signedInAs("ana"));
    const accountChanged = app.watchAccount();
    otherTab({ [AUTH_KEY]: { ...signedInAs("ana")[AUTH_KEY], access_token: "renewed" } });
    expect(accountChanged()).toBe(false);
    expect(app.currentAccount()).toMatchObject({ ...signedIn, email: "ana@example.com" });
  });

  it("changing account changes it here, without ending the new sign-in", async () => {
    const app = await open(signedInAs("ana"));
    otherTab(signedInAs("bia"));
    // The client reports the sign-out late, with Bia's session already stored.
    server.listeners.forEach((listener) => listener("SIGNED_OUT"));
    await settle();
    expect(app.currentAccount()).toMatchObject({ ...signedIn, email: "bia@example.com" });
    expect(storage.get(SIGNED_IN_KEY)).toBe("true");
  });
});

describe("the number of a sign-in", () => {
  type App = Awaited<ReturnType<typeof open>>;
  const signInOf = (app: App) => {
    const account = app.currentAccount();
    return account.status === "signed-in" ? account.signIn : null;
  };

  it.each<[string, (app: App) => unknown]>([
    ["the same email signs in again", (app) => app.signOut().then(() => app.verifyCode("ana@example.com", "123456"))],
    ["the account is erased and the same email signs in", (app) => app.deleteAccount().then(() => app.verifyCode("ana@example.com", "123456"))],
    ["another tab changes the account", () => otherTab(signedInAs("bob"))],
  ])("changes when %s", async (_, change) => {
    const app = await open(signedInAs("ana"));
    const first = signInOf(app);
    expect(first).toEqual(expect.any(Number));
    await change(app);
    await settle();
    expect(app.currentAccount()).toMatchObject(signedIn);
    expect(signInOf(app)).not.toBe(first);
  });

  it("stays while the sign-in lasts", async () => {
    const app = await open(signedInAs("ana"));
    const first = signInOf(app);
    otherTab({ [AUTH_KEY]: { ...signedInAs("ana")[AUTH_KEY], access_token: "renewed" } });
    app.play();
    await settle();
    expect(app.currentAccount()).toMatchObject(signedIn);
    expect(signInOf(app)).toBe(first);
  });
});

describe("another tab changing account while this one waits for the last sync", () => {
  let answer: () => void;
  beforeEach(() => {
    server.answers = new Promise((resolve) => (answer = resolve));
  });

  it("is not signed out by it", async () => {
    const app = await open(signedInAs("ana"));
    void app.signOut();
    otherTab(signedInAs("bob"));
    answer();
    await settle();
    expect(app.currentAccount()).toMatchObject({ ...signedIn, email: "bob@example.com" });
    expect(storage.has(AUTH_KEY)).toBe(true);
  });

  it("does not have its account erased by it", async () => {
    const app = await open(signedInAs("ana"));
    const erased = app.deleteAccount();
    otherTab(signedInAs("bob"));
    answer();
    await settle();
    expect(await erased).toBe("failed");
    expect(server.calls).not.toContain("delete_account");
    expect(app.currentAccount()).toMatchObject({ ...signedIn, email: "bob@example.com" });
  });

  it("does not lose the session of someone still signing in here", async () => {
    const app = await open(signedInAs("ana"));
    const left = app.signOut();
    otherTab({ [AUTH_KEY]: null, [SIGNED_IN_KEY]: null });
    // Bob's code is good, and the database takes a moment over the account that was here before.
    server.takes = 1_000;
    const signedInHere = app.verifyCode("bob@example.com", "123456");
    await vi.advanceTimersByTimeAsync(100);
    answer();
    await left;
    expect(app.currentAccount()).toEqual({ status: "signed-out", ended: false });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await signedInHere).toBe(true);
    expect(app.currentAccount()).toMatchObject({ ...signedIn, email: "bob@example.com" });
  });
});

it("erases the account without the notice of a lost session when a sync finds it gone first", async () => {
  const app = await open(signedInAs("ana"));
  app.play();
  await settle();
  server.takes = 5_000;
  const erased = app.deleteAccount();
  // The last sync is over and the server is erasing the account.
  await vi.advanceTimersByTimeAsync(6_000);
  expect(server.calls).toContain("delete_account");
  server.user = NO_USER;
  page.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(await erased).toBe("erased");
  expect(app.currentAccount()).toEqual({ status: "signed-out", ended: false });
  expect(JSON.parse(storage.get(PROGRESS_KEY)!).sync).toBeUndefined();
});

it("starts each sign-in at the usual pace, however long the last one had been failing", async () => {
  const app = await open(signedInAs("ana"));
  server.refusal = { code: "54000", message: "progress quota exceeded" };
  app.play();
  await vi.advanceTimersByTimeAsync(60 * 60_000);
  await app.signOut();
  await app.verifyCode("bob@example.com", "123456");
  await settle();
  server.calls = [];
  await vi.advanceTimersByTimeAsync(10_000);
  expect(server.calls).toContain("push_progress");
});

describe("a page that was not told of another tab", () => {
  const biaSignedIn = () => {
    for (const [key, value] of Object.entries(signedInAs("bia"))) storage.set(key, JSON.stringify(value));
    const sync = { owner: "bia", cursor: 0, events: [], rounds: [], skipped: 0 };
    storage.set(PROGRESS_KEY, JSON.stringify({ version: 2, daily: { hotcold: {}, flag: {} }, events: [{ ...answer, id: "bia1" }], sync }));
  };

  it("follows it when restored by the Back button, with the progress of now", async () => {
    const app = await open(signedInAs("ana"));
    app.play();
    await settle();
    biaSignedIn();
    screen.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    expect(app.currentAccount()).toMatchObject({ status: "signed-in", email: "bia@example.com" });
    expect(app.events()).toEqual(["bia1"]);
  });

  it("never sends one account's progress under another's session", async () => {
    const app = await open(signedInAs("ana"));
    app.play();
    biaSignedIn();
    await settle();
    expect(app.currentAccount()).toMatchObject({ ...signedIn, email: "bia@example.com" });
    expect(server.events).toEqual([]);
    expect(app.events()).toEqual(["bia1"]);
  });

  it.each(["signOut", "deleteAccount"] as const)("ends nothing of the new account with %s", async (leave) => {
    const app = await open(signedInAs("ana"));
    server.takes = 1_000;
    const left = app[leave]();
    await vi.advanceTimersByTimeAsync(100);
    biaSignedIn();
    server.takes = 0;
    await settle();
    if (leave === "deleteAccount") expect(await left).toBe("failed");
    await settle();
    expect(server.calls).not.toContain("delete_account");
    expect(app.currentAccount()).toMatchObject({ ...signedIn, email: "bia@example.com" });
    expect(JSON.parse(storage.get(AUTH_KEY)!).user.id).toBe("bia");
    expect(app.events()).toEqual(["bia1"]);
  });

  it("gives no token of the new account to a request of the last one", async () => {
    const app = await open(signedInAs("ana"));
    biaSignedIn();
    await expect(app.accessToken()).rejects.toBeInstanceOf(app.SessionUnreachable);
    expect(app.currentAccount()).toMatchObject({ status: "signed-in", email: "bia@example.com" });
    expect(await app.accessToken()).toBe("old");
  });

  it("does not renew the new account's token for a request of the last one", async () => {
    const app = await open(signedInAs("ana"));
    const accountChanged = app.watchAccount();
    expect(accountChanged()).toBe(false);
    biaSignedIn();
    expect(accountChanged()).toBe(true);
    expect(await app.refreshedAccessToken()).toBe(null);
    expect(app.currentAccount()).toMatchObject({ status: "signed-in", email: "bia@example.com" });
    expect(accountChanged()).toBe(true);
  });

  it("stops a long push halfway when the account changes", async () => {
    const app = await open({
      ...signedInAs("ana"),
      [PROGRESS_KEY]: { version: 2, daily: { hotcold: {}, flag: {} }, events: [] },
    });
    server.onPush = () => storage.set(AUTH_KEY, JSON.stringify(signedInAs("bia")[AUTH_KEY]));
    app.play(501);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(server.events).toHaveLength(500);
  });
});

it("clears a sign-in that lost its session", async () => {
  const app = await open({ [SIGNED_IN_KEY]: true });
  expect(app.currentAccount()).toEqual(ended);
  expect(app.isSignedIn()).toBe(false);
});

describe("a tab still on a version without accounts", () => {
  /** It saves only what it knows: the sync state is lost. */
  const save = (...ids: string[]) => ({
    [PROGRESS_KEY]: { version: 2, daily: { hotcold: {}, flag: {} }, events: ids.map((id) => ({ ...answer, id })) },
  });

  it("does not stop the sync when it saves the progress", async () => {
    const app = await open(signedInAs("ana"));
    app.play();
    await settle();
    otherTab(save("e1", "e2"));
    await settle();
    expect(app.currentAccount()).toMatchObject(signedIn);
    expect(server.events).toContainEqual({ ...answer, id: "e2" });
  });

  it("does not hand the progress to the next account", async () => {
    const app = await open(signedInAs("ana"));
    app.play();
    await settle();
    otherTab(save("e1", "e2"));
    await settle();
    await app.signOut();
    server.events = [];
    await app.verifyCode("bia@example.com", "123456");
    await settle();
    expect(app.events()).toEqual([]);
    expect(server.events).toEqual([]);
  });
});

it("reads everything again on opening when rows had been left out", async () => {
  const saved = { version: 2, daily: { hotcold: {}, flag: {} }, events: [] };
  server.events = [answer];
  server.late = [answer];
  const sync = { owner: "ana", cursor: 0, events: [], rounds: [], skipped: 1 };
  const app = await open({ ...signedInAs("ana"), [PROGRESS_KEY]: { ...saved, sync } });
  expect(app.events()).toEqual(["e1"]);
});

describe("signing in after another account", () => {
  const last = {
    [PROGRESS_KEY]: {
      version: 2,
      daily: { hotcold: {}, flag: {} },
      events: [answer],
      sync: { owner: "ana", cursor: 0, events: [], rounds: [], skipped: 0 },
    },
  };

  it("leaves that account's progress with it", async () => {
    const app = await open(last);
    await expect(app.verifyCode("bia@example.com", "123456")).resolves.toBe(true);
    expect(app.events()).toEqual([]);
  });

  // Its server copy is gone: dropping the local one would lose the progress for good.
  it("keeps the progress of an account erased elsewhere", async () => {
    server.erased = ["ana"];
    const app = await open(last);
    await expect(app.verifyCode("bia@example.com", "123456")).resolves.toBe(true);
    expect(app.events()).toEqual(["e1"]);
    await settle();
    expect(server.events).toEqual([answer]);
  });

  it("asks again before giving up on a code already spent", async () => {
    server.database = { code: "500" };
    server.onAsk = () => (server.database = null);
    const app = await open(last);
    await expect(app.verifyCode("bia@example.com", "123456")).resolves.toBe(true);
  });

  it("leaves alone the account another tab signed in to while it cannot tell", async () => {
    const app = await open({ [PROGRESS_KEY]: { version: 2, daily: { hotcold: {}, flag: {} }, events: [], sync: { owner: "ana", cursor: 0, events: [], rounds: [], skipped: 0 } } });
    server.database = NO_NETWORK;
    server.takes = 1_000;
    const bob = app.verifyCode("bob@example.com", "123456");
    await vi.advanceTimersByTimeAsync(100);
    otherTab(signedInAs("carol"));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await bob).toBe(false);
    expect(JSON.parse(storage.get(AUTH_KEY)!).user.id).toBe("carol");
    expect(server.calls).not.toContain("signOut");
    expect(app.currentAccount()).toMatchObject({ status: "signed-in", email: "carol@example.com" });
  });

  it("shows nobody signed in when it cannot tell and the code had replaced another tab's account", async () => {
    const app = await open({ [PROGRESS_KEY]: { version: 2, daily: { hotcold: {}, flag: {} }, events: [], sync: { owner: "ana", cursor: 0, events: [], rounds: [], skipped: 0 } } });
    const bob = app.verifyCode("bob@example.com", "123456");
    // Carol signs in elsewhere while Bob's code is on its way, and his session is stored over hers.
    otherTab({ [SIGNED_IN_KEY]: true, [AUTH_KEY]: signedInAs("carol")[AUTH_KEY] });
    expect(app.currentAccount()).toMatchObject({ status: "signed-in", email: "carol@example.com" });
    server.database = NO_NETWORK;
    await settle();
    expect(await bob).toBe(false);
    expect(storage.has(AUTH_KEY)).toBe(false);
    expect(app.currentAccount()).toEqual(ended);
  });

  it("does not sign in while it cannot tell", async () => {
    server.database = { code: "500" };
    const app = await open(last);
    await expect(app.verifyCode("bia@example.com", "123456")).resolves.toBe(false);
    expect(app.events()).toEqual(["e1"]);
    expect(app.currentAccount()).toEqual({ status: "signed-out" });
    expect(storage.has(AUTH_KEY)).toBe(false);
  });
});

it("reads everything again when a read left something out", async () => {
  const app = await open(signedInAs("ana"));
  const missed = { ...answer, id: "missed" };
  server.events.push(missed);
  server.late.push(missed);
  screen.dispatchEvent(new Event("focus"));
  await settle();
  expect(app.events()).toEqual(["missed"]);
  expect(app.currentAccount()).toMatchObject(signedIn);
});

describe("erasing the account here", () => {
  it("leaves the progress for the next account to adopt", async () => {
    const app = await open(signedInAs("ana"));
    app.play();
    await settle();
    await expect(app.deleteAccount()).resolves.toBe("erased");
    expect(app.currentAccount()).toEqual({ status: "signed-out", ended: false });
    expect(app.events()).toEqual(["e1"]);
    server.events = [];
    await app.verifyCode("bia@example.com", "123456");
    await settle();
    expect(server.events).toEqual([answer]);
  });

  /** What the player is told within the ten seconds each wait may take, or within `ms`, if anything. */
  async function told(erasure: Promise<string>, ms = 10_000) {
    let outcome: string | undefined;
    void erasure.then((o) => (outcome = o));
    await vi.advanceTimersByTimeAsync(ms);
    return outcome;
  }
  const requests = () => server.calls.filter((call) => call === "delete_account").length;

  it("gives up when the last sync hangs, and does not erase once it ends", async () => {
    let answerSync!: () => void;
    server.answers = new Promise((resolve) => (answerSync = resolve));
    const app = await open(signedInAs("ana"));
    expect(await told(app.deleteAccount())).toBe("failed");

    server.events = [{ ...answer, id: "elsewhere" }];
    answerSync();
    await settle();
    expect(requests()).toBe(0);
    expect(app.currentAccount()).toMatchObject(signedIn);
    expect(app.events()).toEqual(["elsewhere"]);

    expect(await told(app.deleteAccount())).toBe("erased");
  });

  it("waits, when asked again, for the last sync already asked for", async () => {
    const app = await open(signedInAs("ana"));
    server.calls = [];
    server.takes = 8_000;
    void app.syncNow();
    // That sync and the last one, eight seconds each.
    expect(await told(app.deleteAccount())).toBe("failed");
    expect(requests()).toBe(0);
    expect(await told(app.deleteAccount(), 20_000)).toBe("erased");
    expect(server.calls.filter((call) => call === "pull_progress")).toHaveLength(2);
  });

  it("does not wait for the last account's sync to erase the next account", async () => {
    server.answers = new Promise(() => {});
    const app = await open(signedInAs("ana"));
    expect(await told(app.deleteAccount())).toBe("failed");
    server.answers = Promise.resolve();
    otherTab(signedInAs("bob"));
    await settle();
    expect(await told(app.deleteAccount())).toBe("erased");
  });

  it.each([
    ["is refused by the database", { code: "57014" }, true, "failed"],
    ["gets no answer", NO_NETWORK, true, "unconfirmed"],
    ["cannot leave without a network", NO_NETWORK, false, "failed"],
  ])("tells what is known when the request %s", async (_, failure, onLine, outcome) => {
    const app = await open(signedInAs("ana"));
    vi.stubGlobal("navigator", { onLine });
    server.database = failure;
    expect(await told(app.deleteAccount())).toBe(outcome);
    expect(app.currentAccount()).toMatchObject({ status: "signed-in", email: "ana@example.com" });
  });

  describe("while the server does not confirm", () => {
    let confirm: () => void;
    beforeEach(() => {
      server.erases = new Promise((resolve) => (confirm = resolve));
    });

    it("says so in seconds, and stays signed in", async () => {
      const app = await open(signedInAs("ana"));
      expect(await told(app.deleteAccount())).toBe("unconfirmed");
      expect(requests()).toBe(1);
      expect(app.currentAccount()).toMatchObject(signedIn);
    });

    it("finishes the job when the confirmation comes late", async () => {
      const app = await open(signedInAs("ana"));
      app.play();
      await settle();
      expect(await told(app.deleteAccount())).toBe("unconfirmed");

      confirm();
      await settle();
      expect(app.currentAccount()).toEqual({ status: "signed-out", ended: false });
      expect(storage.has(AUTH_KEY)).toBe(false);
      expect(app.events()).toEqual(["e1"]);
      expect(JSON.parse(storage.get(PROGRESS_KEY)!).sync).toBeUndefined();
    });

    it.each(["here", "in another tab"])("leaves alone another account signed in %s before the late confirmation", async (where) => {
      const app = await open(signedInAs("ana"));
      expect(await told(app.deleteAccount())).toBe("unconfirmed");
      if (where === "here") {
        await app.signOut();
        await app.verifyCode("bob@example.com", "123456");
      } else {
        otherTab(signedInAs("bob"));
      }
      await settle();

      confirm();
      await settle();
      expect(app.currentAccount()).toMatchObject({ ...signedIn, email: "bob@example.com" });
      expect(JSON.parse(storage.get(AUTH_KEY)!).user.id).toBe("bob");
      expect(JSON.parse(storage.get(PROGRESS_KEY)!).sync.owner).toBe("bob");
    });

    it("waits for the same request when asked again", async () => {
      const app = await open(signedInAs("ana"));
      expect(await told(app.deleteAccount())).toBe("unconfirmed");
      expect(await told(app.deleteAccount())).toBe("unconfirmed");
      const erased = app.deleteAccount();
      confirm();
      expect(await told(erased)).toBe("erased");
      expect(requests()).toBe(1);
      expect(app.currentAccount()).toEqual({ status: "signed-out", ended: false });
    });

    it("asks again, after a new sync, once that request has failed", async () => {
      const app = await open(signedInAs("ana"));
      expect(await told(app.deleteAccount())).toBe("unconfirmed");
      server.refusal = { code: "57014" };
      confirm();
      await settle();
      expect(app.currentAccount()).toMatchObject(signedIn);

      server.refusal = null;
      server.events = [{ ...answer, id: "elsewhere" }];
      expect(await told(app.deleteAccount())).toBe("erased");
      expect(requests()).toBe(2);
      expect(app.events()).toEqual(["elsewhere"]);
    });

    it("does not take the last account's request for one of the next account", async () => {
      const app = await open(signedInAs("ana"));
      expect(await told(app.deleteAccount())).toBe("unconfirmed");
      otherTab(signedInAs("bob"));
      await settle();
      server.erases = new Promise(() => {});
      const erased = app.deleteAccount();
      confirm();
      expect(await told(erased)).toBe("unconfirmed");
      expect(requests()).toBe(2);
      expect(app.currentAccount()).toMatchObject({ ...signedIn, email: "bob@example.com" });
    });
  });
});

describe("the profile", () => {
  const named = (nickname: string | null) => ({ nickname, gender: "neutral", title: null });
  const synced = (owner: string, nickname: string) => ({
    [PROFILE_KEY]: { ...named(nickname), seen: null, sync: { owner, copy: named(nickname), offered: [] } },
  });
  const pushes = () => server.calls.filter((call) => call === "push_profile").length;
  const comeBack = async () => {
    screen.dispatchEvent(new Event("focus"));
    await settle();
  };

  it("goes up when changed, and costs no request of its own otherwise", async () => {
    const app = await open(signedInAs("ana"));
    app.rename("Ana");
    await settle();
    expect(server.profiles).toEqual({ ana: named("Ana") });
    expect(app.currentAccount()).toMatchObject(signedIn);

    server.calls = [];
    await comeBack();
    app.play();
    await settle();
    expect(pushes()).toBe(0);
  });

  it("comes from another device when the player comes back", async () => {
    const app = await open({ ...signedInAs("ana"), ...synced("ana", "Ana") });
    server.profiles = { ana: named("Aninha") };
    await comeBack();
    expect(app.nickname()).toBe("Aninha");
  });

  it("is the account's on the first sign-in of a device", async () => {
    server.profiles = { ana: named("Ana") };
    const app = await open({ [PROFILE_KEY]: named("Bia") });
    await app.verifyCode("ana@example.com", "123456");
    await settle();
    expect(app.nickname()).toBe("Ana");
    expect(pushes()).toBe(0);
  });

  it("is the account's even if the player chooses something here before it is read", async () => {
    const theirs = { nickname: "Ana", gender: "f", title: "firstColour" };
    server.profiles = { ana: theirs };
    const app = await open();
    await app.verifyCode("ana@example.com", "123456");
    app.rename("Lia");
    await settle();
    expect(app.nickname()).toBe("Ana");
    expect(server.profiles).toEqual({ ana: theirs });
  });

  it("sent with no answer never goes to the next account, even after the page was closed", async () => {
    const app = await open({ [PROFILE_KEY]: named("Ana") });
    server.onPushProfile = () => {
      server.database = NO_NETWORK;
      throw new TypeError("Failed to fetch");
    };
    await app.verifyCode("ana@example.com", "123456");
    await settle();
    expect(server.profiles).toEqual({ ana: named("Ana") });
    expect(app.currentAccount()).toMatchObject(offline);
    await app.signOut();

    server.database = null;
    server.onPushProfile = () => {};
    const reopened = await open();
    await reopened.verifyCode("bia@example.com", "123456");
    await settle();
    expect(reopened.nickname()).toBeNull();
    expect(server.profiles).toEqual({ ana: named("Ana") });
  });

  it("goes up once for each choice, with no sync of its own after it", async () => {
    const app = await open(signedInAs("ana"));
    server.calls = [];
    app.rename("Ana");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.calls).toEqual(["pull_progress", "push_profile"]);
  });

  it("is the device's when the account has none", async () => {
    const app = await open({ [PROFILE_KEY]: named("Bia") });
    await app.verifyCode("ana@example.com", "123456");
    await settle();
    expect(server.profiles).toEqual({ ana: named("Bia") });
  });

  it("changed offline goes up later, over what another device sent meanwhile", async () => {
    const app = await open({ ...signedInAs("ana"), ...synced("ana", "Ana") });
    server.database = { message: "Failed to fetch" };
    app.rename("Lia");
    await settle();
    expect(app.currentAccount()).toMatchObject(offline);
    server.database = null;
    server.profiles = { ana: named("Bia") };
    await vi.advanceTimersByTimeAsync(10_000);
    expect(server.profiles).toEqual({ ana: named("Lia") });
    expect(app.nickname()).toBe("Lia");
  });

  it("changed while a push is on the way goes up right after", async () => {
    const app = await open(signedInAs("ana"));
    server.onPushProfile = () => {
      server.onPushProfile = () => {};
      app.rename("Lia");
    };
    app.rename("Ana");
    await settle();
    expect(app.nickname()).toBe("Lia");
    await settle();
    expect(server.profiles).toEqual({ ana: named("Lia") });
    expect(pushes()).toBe(2);
  });

  it("changed in another tab goes up", async () => {
    const app = await open({ ...signedInAs("ana"), ...synced("ana", "Ana") });
    otherTab({ [PROFILE_KEY]: { ...synced("ana", "Ana")[PROFILE_KEY], nickname: "Lia" } });
    expect(app.nickname()).toBe("Lia");
    await settle();
    expect(server.profiles).toEqual({ ana: named("Lia") });
  });

  it("refused by the server is tried again at the usual pace, without holding the progress", async () => {
    const app = await open(signedInAs("ana"));
    server.profileRefusal = { code: "23514", message: "check constraint" };
    app.rename("Ana");
    app.play();
    await settle();
    expect(server.events).toEqual([answer]);
    expect(app.currentAccount()).toMatchObject({ status: "signed-in", failed: "refused", syncing: false });

    server.events.push({ ...answer, id: "elsewhere" });
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(app.events()).toEqual(["e1", "elsewhere"]);
    server.calls = [];
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(pushes()).toBe(6);

    server.profileRefusal = null;
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(app.currentAccount()).toMatchObject(signedIn);
    expect(server.profiles).toEqual({ ana: named("Ana") });
  });

  it("goes up even when the server refuses the progress", async () => {
    const app = await open(signedInAs("ana"));
    server.refusal = { code: "54000", message: "progress quota exceeded" };
    app.play();
    app.rename("Ana");
    await settle();
    expect(server.profiles).toEqual({ ana: named("Ana") });
    expect(app.currentAccount()).toMatchObject({ failed: "refused" });
  });

  it("waits on a database from before profiles, while the progress goes on syncing", async () => {
    server.profiles = null;
    const app = await open(signedInAs("ana"));
    app.rename("Ana");
    app.play();
    await settle();
    expect(server.events).toEqual([answer]);
    expect(app.currentAccount()).toMatchObject(signedIn);
    expect(pushes()).toBe(0);

    server.profiles = {};
    await comeBack();
    expect(server.profiles).toEqual({ ana: named("Ana") });
  });

  it("stays with its account when another signs in", async () => {
    const app = await open({ ...signedInAs("ana"), ...synced("ana", "Ana") });
    await app.signOut();
    await app.verifyCode("bia@example.com", "123456");
    await settle();
    expect(app.nickname()).toBeNull();
    expect(server.profiles).toEqual({ ana: named("Ana") });
  });

  it("never goes to the account another tab changed to while it was on the way", async () => {
    const app = await open({ ...signedInAs("ana"), ...synced("ana", "Ana") });
    server.takes = 1_000;
    app.rename("Lia");
    // The read is on the way when the other tab signs Bia in, untold.
    await vi.advanceTimersByTimeAsync(2_500);
    for (const [key, value] of Object.entries(signedInAs("bia"))) storage.set(key, JSON.stringify(value));
    await comeBack();
    await settle();
    expect(app.currentAccount()).toMatchObject({ ...signedIn, email: "bia@example.com" });
    expect(server.profiles).not.toHaveProperty("bia");
    expect(app.nickname()).toBeNull();
  });

  it("of an account erased elsewhere joins the next one", async () => {
    server.erased = ["ana"];
    const sync = { owner: "ana", cursor: 0, events: [], rounds: [], skipped: 0 };
    const app = await open({
      ...synced("ana", "Ana"),
      [PROGRESS_KEY]: { version: 2, daily: { hotcold: {}, flag: {} }, events: [], sync },
    });
    await app.verifyCode("bia@example.com", "123456");
    await settle();
    expect(app.nickname()).toBe("Ana");
    expect(server.profiles).toEqual({ bia: named("Ana") });
  });

  it("stays here when the account is erased here, and joins the next one", async () => {
    const app = await open(signedInAs("ana"));
    app.rename("Ana");
    await settle();
    await app.deleteAccount();
    server.profiles = {};
    expect(app.nickname()).toBe("Ana");
    await app.verifyCode("bia@example.com", "123456");
    await settle();
    expect(server.profiles).toEqual({ bia: named("Ana") });
  });
});

it("gives no token, instead of an outage, to a request whose session ended meanwhile", async () => {
  const app = await open(signedInAs("ana"));
  const token = app.accessToken();
  otherTab({ [AUTH_KEY]: null, [SIGNED_IN_KEY]: null });
  expect(await token).toBe(null);
  expect(app.currentAccount()).toEqual(ended);
});

describe("the daily climbs", () => {
  it("go up once finished, and only once", async () => {
    const app = await open(signedInAs("ana"));
    app.climb(7, 4);
    await settle();
    expect(server.climbs).toEqual({});
    app.climb(7);
    await settle();
    expect(server.climbs).toEqual({ ana: [{ day: 7, round: climb() }] });

    server.calls = [];
    app.play();
    await settle();
    expect(server.calls.filter((call) => call === "push_progress")).toHaveLength(1);
    expect(app.currentAccount()).toMatchObject(signedIn);
  });

  it("come to a new device, and to one whose last read was too old to know them", async () => {
    server.climbs = { ana: [{ day: 7, round: climb() }] };
    const app = await open(signedInAs("ana"));
    expect(app.climbs()).toEqual([7]);

    server.climbs.ana.push({ day: 8, round: climb() });
    server.climbsMissed = true;
    screen.dispatchEvent(new Event("focus"));
    await settle();
    expect(app.climbs()).toEqual([7, 8]);
  });

  it("played before any sign-in join the first account", async () => {
    const app = await open();
    app.climb(7);
    await app.verifyCode("ana@example.com", "123456");
    await settle();
    expect(server.climbs).toEqual({ ana: [{ day: 7, round: climb() }] });
  });

  it("never go to the next account, and come back with their own", async () => {
    const app = await open(signedInAs("ana"));
    app.climb(7);
    await settle();
    await app.signOut();
    // Played signed in, and not sent.
    app.climb(8);
    await app.verifyCode("bob@example.com", "123456");
    await settle();
    expect(app.climbs()).toEqual([]);
    app.climb(9);
    await settle();
    expect(server.climbs).toEqual({ ana: [{ day: 7, round: climb() }], bob: [{ day: 9, round: climb() }] });

    await app.signOut();
    await app.verifyCode("ana@example.com", "123456");
    await settle();
    expect(app.climbs()).toEqual([7]);
    expect(server.climbs!.bob).toHaveLength(1);
  });

  it("played signed out and in no history join the account that signs in next", async () => {
    const app = await open(signedInAs("ana"));
    app.climb(7);
    await settle();
    await app.signOut();
    app.climb(8, 5, { signedOut: true });
    app.climb(9, 2, { signedOut: true });
    await app.verifyCode("bob@example.com", "123456");
    await settle();
    expect(app.climbs()).toEqual([8, 9]);
    expect(server.climbs).toEqual({ ana: [{ day: 7, round: climb() }], bob: [{ day: 8, round: climb() }] });
  });

  it("are left to the daily server while it takes their day", async () => {
    vi.stubEnv("NEXT_PUBLIC_DAILY_API_URL", "http://daily.test");
    vi.setSystemTime(new Date("2026-03-02T15:00:00Z"));
    const app = await open(signedInAs("ana"));
    const { currentDay } = await import("./today");
    const today = currentDay();
    for (const ago of [0, 1, 2]) app.climb(today - ago);
    await settle();
    expect(server.climbs).toEqual({ ana: [{ day: today - 2, round: climb() }] });
    // The server said it takes no more of yesterday's.
    app.climb(today - 1, 5, { closed: true });
    await settle();
    expect(server.climbs!.ana.map(({ day }) => day)).toEqual([today - 2, today - 1]);
    await vi.advanceTimersByTimeAsync(2 * 24 * 60 * 60_000);
    screen.dispatchEvent(new Event("focus"));
    await settle();
    expect(server.climbs!.ana.map(({ day }) => day)).toEqual([today - 2, today - 1, today]);
  });

  it("keep the title they earned for their player, whoever signs in meanwhile", async () => {
    const app = await open(signedInAs("ana"));
    for (let day = 1; day <= 7; day++) app.climb(day);
    await settle();
    expect(app.hasWeekTitle()).toBe(true);

    await app.signOut();
    await app.verifyCode("bob@example.com", "123456");
    await settle();
    expect(app.hasWeekTitle()).toBe(false);

    await app.signOut();
    await app.verifyCode("ana@example.com", "123456");
    await settle();
    expect(app.hasWeekTitle()).toBe(true);
  });

  it("stay on the device on a database from before them, while the progress goes on syncing", async () => {
    server.climbs = null;
    const app = await open(signedInAs("ana"));
    app.climb(7);
    app.play();
    await settle();
    expect(app.currentAccount()).toMatchObject(signedIn);
    expect(server.events).toHaveLength(1);

    server.climbs = {};
    screen.dispatchEvent(new Event("focus"));
    await settle();
    expect(server.climbs).toEqual({ ana: [{ day: 7, round: climb() }] });
  });

  it("wait while the server refuses them, without holding the profile", async () => {
    const app = await open(signedInAs("ana"));
    server.refusal = { code: "54000" };
    app.climb(7);
    app.rename("Ana");
    await settle();
    expect(app.currentAccount()).toMatchObject({ failed: "refused" });
    expect(server.profiles).toMatchObject({ ana: { nickname: "Ana" } });

    server.refusal = null;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(server.climbs).toEqual({ ana: [{ day: 7, round: climb() }] });
  });

  it("of an erased account join the next one", async () => {
    const app = await open(signedInAs("ana"));
    app.climb(7);
    await settle();
    expect(await app.deleteAccount()).toBe("erased");
    server.climbs = {};
    await app.verifyCode("bob@example.com", "123456");
    await settle();
    expect(server.climbs).toEqual({ bob: [{ day: 7, round: climb() }] });
  });
});

describe("the place to come back to after the sign-in", () => {
  beforeEach(() => {
    const tab = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => tab.get(key) ?? null,
      setItem: (key: string, value: string) => void tab.set(key, value),
      removeItem: (key: string) => void tab.delete(key),
    });
  });

  /** A signed-out page where the player was on the way to a challenge, then signed in. */
  async function cameFromFlag() {
    const app = await open();
    const destination = await import("./after-sign-in");
    destination.rememberDestination({ mode: "flag" });
    await app.verifyCode("ana@example.com", "123456");
    await settle();
    expect(destination.rememberedDestination()).toEqual({ mode: "flag" });
    return { app, ...destination };
  }

  type App = Awaited<ReturnType<typeof open>>;

  it.each([
    ["the player signs out", (app: App) => app.signOut()],
    ["the account is erased", (app: App) => app.deleteAccount()],
    ["the session expires", () => otherTab({ [AUTH_KEY]: null, [SIGNED_IN_KEY]: null })],
    ["another account takes over", () => otherTab(signedInAs("bia"))],
  ])("is gone when %s", async (_, end) => {
    const { app, rememberedDestination } = await cameFromFlag();
    await end(app);
    await settle();
    expect(rememberedDestination()).toBe(null);
  });

  it("stays when remembered after signing out, for the next sign-in", async () => {
    const { app, rememberDestination, rememberedDestination } = await cameFromFlag();
    await app.signOut();
    rememberDestination({ mode: "hotcold" });
    await app.verifyCode("bia@example.com", "123456");
    await settle();
    expect(rememberedDestination()).toEqual({ mode: "hotcold" });
  });

  it("is not offered to another account when the sign-in ended while the page was away", async () => {
    await cameFromFlag();
    // The page loads again, already signed out.
    storage.delete(AUTH_KEY);
    storage.delete(SIGNED_IN_KEY);
    const app = await open();
    const { rememberedDestination } = await import("./after-sign-in");
    await app.verifyCode("bia@example.com", "123456");
    await settle();
    expect(rememberedDestination()).toBe(null);
  });
});

describe("signing out here", () => {
  it("ends without the notice, even when the client cannot load", async () => {
    server.loads = false;
    const app = await open(signedInAs("ana"));
    await app.signOut();
    expect(app.currentAccount()).toEqual({ status: "signed-out", ended: false });
    expect(storage.has(AUTH_KEY)).toBe(false);
  });
});
