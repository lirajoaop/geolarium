import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claimPathDays, type PathDay } from "@/engine/path-days";
import { hasEveryClimb, markSynced, mergeClimbs, pendingClimbs, type RemoteClimb, type ServerClimb } from "@/engine/path-sync";

const session = vi.hoisted(() => ({ player: "ana" as string | null, signIn: 1, listeners: new Set<() => void>() }));

vi.mock("./account", () => ({
  RETRY_MS: 10_000,
  LONGEST_RETRY_MS: 300_000,
  WAKE_MS: 100,
  SessionUnreachable: class SessionUnreachable extends Error {},
  isSignedIn: () => session.player !== null,
  currentAccount: () => (session.player ? { status: "signed-in", signIn: session.signIn } : { status: "signed-out" }),
  subscribeAccount: (listener: () => void) => session.listeners.add(listener),
  accessToken: async () => session.player,
  refreshedAccessToken: async () => session.player,
  watchAccount: () => {
    const mine = session.player;
    return () => session.player !== null && session.player !== mine;
  },
}));

const DAY = 60;
const PROMPTS = ["q1", "q2", "q3", "q4", "q5"];
const ALL = ["ARG", "FRA", "JPN", "EGY", "USA"];

/** The daily server, by the rules of `daily.AnswerClimb` and of `climbOpen`. */
const server = {
  prompts: PROMPTS,
  climbs: {} as Record<string, { answers: string[]; unranked: boolean }>,
  /** What the next requests get instead of an answer, in order; "lost" takes the answer and loses the reply. */
  failures: [] as ("offline" | "lost" | [status: number, error?: string])[],
  requests: [] as string[],
  /** How long it takes over each read. */
  reads: 0,
  /** Its day, which is not this device's while a clock is off or midnight passes on the way. */
  today: DAY,
  /** The history of the account, where it writes each climb that ends. */
  history: [] as RemoteClimb[],
};

/** The device's storage, shared by its tabs. */
let storage: Map<string, string>;
let page: EventTarget;
let store: typeof import("./path-store");
let climbs: typeof import("./climb-server");

const climbOf = (player: string) => (server.climbs[player] ??= { answers: [], unranked: false });

async function answer(url: string, init: RequestInit): Promise<Response> {
  const player = ((init.headers as Record<string, string>).Authorization ?? "").replace("Bearer ", "");
  const sent = init.body ? (JSON.parse(String(init.body)) as { day: number; prompts: string[]; answers: string[]; unranked: boolean }) : null;
  const day = sent ? sent.day : Number(new URL(url).searchParams.get("day"));
  server.requests.push(sent ? `${player} ${sent.answers.join("+")}${sent.unranked ? " unranked" : ""}` : `${player} ?`);
  const failure = server.failures.shift();
  if (!sent && server.reads) await new Promise((resolve) => setTimeout(resolve, server.reads));
  if (failure === "offline") throw new TypeError("Failed to fetch");
  const refuse = (status: number, error?: string) => new Response(error ? JSON.stringify({ error }) : "404 page not found", { status });
  if (Array.isArray(failure)) return refuse(...failure);
  if (!player) return refuse(401, "unauthorized");
  const begun = Boolean(server.climbs[player]?.answers.length) || (sent !== null && sent.answers.length > 1);
  if (day !== server.today && !(day === server.today - 1 && begun)) return refuse(403, "closed");
  const mine = climbOf(player);
  if (sent) {
    if (sent.prompts.join() !== server.prompts.join()) return refuse(409, "other_questions");
    if (!mine.answers.slice(0, sent.answers.length).every((id, i) => sent.answers[i] === id)) return refuse(409, "answered");
    const added = sent.answers.length - mine.answers.length;
    if (added > 0) Object.assign(mine, { answers: sent.answers, unranked: mine.unranked || sent.unranked || added > 1 });
    if (added > 0 && mine.answers.length === 5 && !server.history.some((climb) => climb.day === day)) server.history.push(finished(day, mine.answers));
  }
  if (failure === "lost") throw new TypeError("Failed to fetch");
  const reply: ServerClimb = { prompts: server.prompts, answers: mine.answers, bands: mine.answers.map(() => 3), unranked: mine.unranked };
  return new Response(JSON.stringify(reply), { status: 200 });
}

/** A finished climb as the history has it. */
const finished = (day: number, answers: string[]): RemoteClimb => ({ day, round: { prompts: server.prompts, answers, bands: answers.map(() => 3 as const) } });

const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const mine = () => store.readPathDays().days[DAY] as PathDay | undefined;

/** Answers the next question on this device, the balloon flying at once. */
function give(id: string, more: Partial<PathDay> = {}) {
  store.updatePathDays((saved) => {
    const now = saved.days[DAY] ?? { prompts: PROMPTS, answers: [], bands: [], flown: 0 };
    const answers = [...now.answers, id];
    return { ...saved, days: { ...saved.days, [DAY]: { ...now, answers, bands: [...now.bands, 3], flown: answers.length, ...more } } };
  });
}

/** Opens a page of the game: another one on this device forgets everything but what is stored. */
async function open() {
  const now = Date.now();
  vi.clearAllTimers();
  // Clearing the timers takes the clock back too.
  vi.setSystemTime(now);
  page = new EventTarget();
  vi.stubGlobal("window", page);
  session.listeners.clear();
  vi.resetModules();
  store = await import("./path-store");
  climbs = await import("./climb-server");
  climbs.resumeClimbs();
  await pass();
}

/** Opens the page of the climb, which plays whatever the server tells. */
const visit = (hear: () => boolean = () => true) => climbs.hearClimb(DAY, hear);

/** Another player signs in, or nobody. */
function signIn(player: string | null) {
  if (player && store.readPathDays().owner) store.updatePathDays((days) => claimPathDays(days, player));
  Object.assign(session, { player, signIn: session.signIn + 1 });
  session.listeners.forEach((listener) => listener());
}

/** What `account.ts` does with the climbs in a sync: reads the history, then sends what it lacks. */
function syncHistory(today = DAY) {
  const total = server.history.length;
  store.updatePathDays((days) => mergeClimbs(days, { rounds: [], total }, false));
  if (!hasEveryClimb(store.readPathDays(), total)) store.updatePathDays((days) => mergeClimbs(days, { rounds: server.history, total }, true));
  const pending = pendingClimbs(store.readPathDays(), today);
  for (const climb of pending) if (!server.history.some(({ day }) => day === climb.day)) server.history.push(structuredClone(climb));
  store.updatePathDays((days) => markSynced(days, pending));
}

const DAY_MS = 24 * 60 * 60_000;
/** Moves the clocks of the device and of the server. */
function nextDay(days = 1) {
  vi.setSystemTime(Date.now() + days * DAY_MS);
  server.today += days;
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-02T15:00:00Z"));
  vi.stubEnv("NEXT_PUBLIC_DAILY_API_URL", "http://daily.test");
  storage = new Map();
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  });
  vi.stubGlobal("fetch", answer);
  Object.assign(server, { prompts: PROMPTS, climbs: {}, failures: [], requests: [], reads: 0, today: DAY, history: [] });
  session.player = "ana";
  await open();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("a climb kept in step with the server", () => {
  it("is read once by its page, then sends each answer as it is given", async () => {
    visit();
    await pass();
    for (const id of ALL) {
      give(id);
      await pass();
    }
    expect(server.requests).toEqual(["ana ?", "ana ARG", "ana ARG+FRA", "ana ARG+FRA+JPN", "ana ARG+FRA+JPN+EGY", "ana ARG+FRA+JPN+EGY+USA"]);
    expect(server.climbs.ana).toEqual({ answers: ALL, unranked: false });
    await pass(60 * 60_000);
    expect(server.requests).toHaveLength(6);
  });

  it("goes on from what another device answered", async () => {
    server.climbs.ana = { answers: ["DEU", "BRA"], unranked: false };
    visit();
    await pass();
    expect(mine()).toMatchObject({ answers: ["DEU", "BRA"], flown: 2 });
    give("JPN");
    await pass();
    expect(server.climbs.ana).toEqual({ answers: ["DEU", "BRA", "JPN"], unranked: false });
  });

  it("brings in the answer another device gave first to the same question", async () => {
    visit();
    await pass();
    give("ARG");
    await pass();
    climbOf("ana").answers = ["ARG", "DEU"];
    give("FRA");
    await pass();
    expect(mine()?.answers).toEqual(["ARG", "DEU"]);
    expect(server.climbs.ana).toEqual({ answers: ["ARG", "DEU"], unranked: false });
  });

  it("counts an answer once when its reply is lost", async () => {
    visit();
    await pass();
    server.failures = ["lost"];
    give("ARG");
    await pass();
    give("FRA");
    await pass(10_000);
    expect(server.climbs.ana).toEqual({ answers: ["ARG", "FRA"], unranked: false });
  });

  it("sends the answers left waiting one at a time, so they still count", async () => {
    visit();
    await pass();
    server.failures = Array(6).fill("offline");
    for (const id of ALL) {
      give(id);
      await pass();
    }
    expect(mine()?.answers).toEqual(ALL);
    await pass(10 * 60_000);
    expect(server.climbs.ana).toEqual({ answers: ALL, unranked: false });
  });

  it("still counts when two answers come before a slow first read", async () => {
    server.reads = 8000;
    visit();
    await pass(3000);
    give("ARG");
    await pass(4000);
    give("FRA");
    await pass(60_000);
    expect(server.climbs.ana).toEqual({ answers: ["ARG", "FRA"], unranked: false });
  });

  it("stays out of the ranking when played signed out", async () => {
    signIn(null);
    give("ARG", { signedOut: true });
    give("FRA");
    await pass(60_000);
    expect(server.requests).toEqual([]);
    signIn("ana");
    await pass();
    expect(server.climbs.ana).toEqual({ answers: ["ARG", "FRA"], unranked: true });
  });

  it("asks the server for nothing while there is nothing to send and no page to hear", async () => {
    await pass(60 * 60_000);
    page.dispatchEvent(new Event("focus"));
    await pass(1000);
    expect(server.requests).toEqual([]);
  });

  it("asks no more once its page is left with nothing to send", async () => {
    server.failures = ["offline"];
    const leave = visit();
    await pass();
    const timers = vi.getTimerCount();
    leave();
    expect(vi.getTimerCount()).toBe(timers - 1);
    await pass(60 * 60_000);
    expect(server.requests).toEqual(["ana ?"]);
  });

  it("is read again on each visit to its page", async () => {
    visit()();
    await pass();
    climbOf("ana").answers = ["DEU"];
    visit();
    await pass();
    expect(mine()?.answers).toEqual(["DEU"]);
  });
});

describe("the last answer, not sent in time", () => {
  /** Plays to the end with the last answer refused by the network. */
  async function missLast() {
    visit();
    await pass();
    for (const id of ALL.slice(0, 4)) {
      give(id);
      await pass();
    }
    server.failures = Array(3).fill("offline");
    give("USA");
    await pass(1000);
    expect(server.climbs.ana.answers).toHaveLength(4);
    server.failures = [];
  }

  it("goes up from the next page opened, whichever it is", async () => {
    await missLast();
    await open();
    expect(server.climbs.ana).toEqual({ answers: ALL, unranked: false });
  });

  it("goes up the day after too, and not later", async () => {
    await missLast();
    nextDay();
    const stored = new Map(storage);
    await open();
    expect(server.climbs.ana).toEqual({ answers: ALL, unranked: false });

    climbOf("ana").answers = ALL.slice(0, 4);
    server.history = [];
    server.requests = [];
    storage = stored;
    nextDay();
    await open();
    await pass(60 * 60_000);
    expect(server.requests).toEqual([]);
    syncHistory(server.today);
    expect(server.history).toEqual([finished(DAY, ALL)]);
  });

  it("goes up at once from the page still open, whatever screen it shows", async () => {
    await missLast();
    page.dispatchEvent(new Event("online"));
    await pass(100);
    expect(server.climbs.ana).toEqual({ answers: ALL, unranked: false });
    expect(server.history).toEqual([finished(DAY, ALL)]);
  });
});

describe("two devices, and the history of the account", () => {
  it("end with the climb of the server on the screen, visit after visit", async () => {
    visit();
    await pass();
    for (const id of ALL.slice(0, 3)) {
      give(id);
      await pass();
    }
    server.failures = Array(20).fill("offline");
    for (const id of ALL.slice(3)) {
      give(id);
      await pass();
    }
    const theirs = [...ALL.slice(0, 3), "DEU"];
    climbOf("ana").answers = theirs;
    server.failures = [];
    // The history comes back first: it is not told of a day still open.
    syncHistory();
    expect(server.history).toEqual([]);
    page.dispatchEvent(new Event("online"));
    await pass(1000);
    expect(mine()?.answers).toEqual(theirs);

    // The other device ends the climb.
    climbOf("ana").answers = [...theirs, "BRA"];
    server.history = [finished(DAY, [...theirs, "BRA"])];
    for (let i = 0; i < 3; i++) {
      await open();
      const leave = visit();
      await pass(1000);
      expect(mine()?.answers).toEqual([...theirs, "BRA"]);
      syncHistory();
      expect(mine()?.answers).toEqual([...theirs, "BRA"]);
      leave();
    }
  });

  it("keep the climb finished here when the other's was left halfway until the day was over", async () => {
    visit();
    await pass();
    server.failures = Array(20).fill("offline");
    for (const id of ALL) {
      give(id);
      await pass();
    }
    climbOf("ana").answers = ["ARG", "DEU"];
    server.failures = [];
    nextDay();
    await open();
    expect(mine()?.answers).toEqual(ALL);
    syncHistory(server.today);
    expect(server.history).toEqual([finished(DAY, ALL)]);
  });

  it("ask nothing of a climb the history has", async () => {
    server.history = [finished(DAY, ALL)];
    syncHistory();
    await open();
    visit();
    await pass(60_000);
    expect(server.requests).toEqual([]);
  });
});

describe("a day over before the server heard of it", () => {
  it("goes to the history, without another word to the server", async () => {
    server.failures = Array(100).fill("offline");
    for (const id of ALL) give(id);
    await pass(1000);
    server.failures = [];
    server.requests = [];
    nextDay();
    await open();
    expect(server.requests).toEqual(["ana ?"]);
    expect(mine()).toMatchObject({ answers: ALL, closed: true });
    syncHistory(server.today);
    expect(server.history).toEqual([finished(DAY, ALL)]);
    expect(server.climbs).toEqual({});
    await open();
    visit();
    await pass(60 * 60_000);
    expect(server.requests).toEqual(["ana ?"]);
  });

  it("can be the one whose first answer was on its way at midnight", async () => {
    visit();
    await pass();
    server.today++;
    give("ARG");
    await pass();
    expect(mine()?.closed).toBeUndefined();
    vi.setSystemTime(Date.now() + DAY_MS);
    await pass(10_000);
    expect(mine()?.closed).toBe(true);
    const { length } = server.requests;
    give("FRA");
    await pass(60 * 60_000);
    expect(server.requests).toHaveLength(length);
  });

  it("goes on after midnight when the server had its first answer", async () => {
    visit();
    await pass();
    give("ARG");
    await pass();
    nextDay();
    give("FRA");
    await pass();
    expect(server.climbs.ana).toEqual({ answers: ["ARG", "FRA"], unranked: false });
  });
});

describe("a server that does not take the climb", () => {
  it("is asked once in a visit to the site when it is from before the climb", async () => {
    server.failures = Array(5000).fill([404]);
    give("ARG");
    for (let i = 0; i < 10; i++) {
      const leave = visit();
      await pass(1000);
      leave();
    }
    await pass(60 * 60_000);
    expect(server.requests).toHaveLength(1);
    expect(mine()?.answers).toEqual(["ARG"]);
    // Opened again, the site finds the server up to date.
    server.failures = [];
    await open();
    expect(server.climbs.ana).toEqual({ answers: ["ARG"], unranked: false });
  });

  it("does not have the climb tried over and over, on a visit or more", async () => {
    server.failures = Array(5000).fill([500, "internal"]);
    give("ARG");
    await pass(60 * 60_000);
    const { length } = server.requests;
    expect(length).toBeLessThan(25);
    for (let i = 0; i < 10; i++) {
      const leave = visit();
      await pass(1000);
      leave();
    }
    await pass(60 * 60_000);
    expect(server.requests.length).toBeLessThan(length + 10 + 25);
    // Nor for a day that is over.
    vi.setSystemTime(Date.now() + 3 * DAY_MS);
    await pass(10 * 60_000);
    server.requests = [];
    await pass(24 * 60 * 60_000);
    expect(server.requests).toEqual([]);
  });

  it("is not hurried by what changes here other than a new answer", async () => {
    server.failures = Array(500).fill([500, "internal"]);
    give("ARG");
    await pass();
    for (const flown of [0, 1]) {
      store.updatePathDays((days) => ({ ...days, days: { ...days.days, [DAY]: { ...mine()!, flown } } }));
      await pass();
    }
    expect(server.requests).toHaveLength(1);
    give("FRA");
    await pass();
    expect(server.requests).toHaveLength(2);
  });

  it("is left alone when it refuses every answer", async () => {
    server.failures = Array(500).fill([409, "answered"]);
    give("ARG");
    await pass(60 * 60_000);
    expect(server.requests.length).toBeLessThan(10);
  });

  it("is waited for when its day has not begun yet", async () => {
    server.today--;
    visit();
    give("ARG");
    await pass(1000);
    expect(server.climbs).toEqual({});
    server.today++;
    await pass(60_000);
    expect(server.climbs.ana).toEqual({ answers: ["ARG"], unranked: false });
  });

  it("does not stop a climb with other questions, which goes to the history in the end", async () => {
    server.prompts = [...PROMPTS.slice(0, 4), "q9"];
    for (const id of ALL) give(id);
    await pass(60 * 60_000);
    expect(mine()).toMatchObject({ prompts: PROMPTS, answers: ALL });
    expect(server.requests).toEqual(["ana ?"]);
    expect(pendingClimbs(store.readPathDays(), DAY + 1)).toEqual([]);
    expect(pendingClimbs(store.readPathDays(), DAY + 2)).toHaveLength(1);
  });

  it("does not bring in a climb this version of the game can't play", async () => {
    server.climbs.ana = { answers: ["DEU"], unranked: false };
    visit(() => false);
    await pass();
    give("ARG");
    await pass(60_000);
    expect(mine()?.answers).toEqual(["ARG"]);
    expect(server.requests).toEqual(["ana ?"]);

    // Nor does another page, which can't tell.
    await open();
    await pass(60_000);
    expect(mine()?.answers).toEqual(["ARG"]);
    expect(server.climbs.ana.answers).toEqual(["DEU"]);
  });
});

describe("the player", () => {
  it("who signs out with an answer on its way has it kept, and sends no more", async () => {
    visit();
    await pass();
    give("ARG");
    signIn(null);
    await pass();
    give("FRA", { signedOut: true });
    await pass(60 * 60_000);
    expect(server.climbs).toEqual({ ana: { answers: ["ARG"], unranked: false } });
    expect(server.requests).toHaveLength(2);
  });

  it("who signs out and in again has one request at a time still", async () => {
    server.reads = 5000;
    give("ARG");
    await pass(1000);
    signIn(null);
    signIn("ana");
    // The first read ends, and leaves the answer for the second to send.
    await pass(4500);
    expect(server.requests).toEqual(["ana ?", "ana ?"]);
    await pass(60_000);
    expect(server.requests).toEqual(["ana ?", "ana ?", "ana ARG"]);
  });

  it("who comes next gets nothing of the last one's, nor of an answer on its way", async () => {
    store.updatePathDays((days) => ({ ...days, owner: "ana" }));
    server.climbs.ana = { answers: ["DEU"], unranked: false };
    server.reads = 5000;
    visit();
    await pass(1000);
    signIn("bia");
    await pass(60_000);
    expect(mine()).toBeUndefined();
    give("ARG");
    await pass(60_000);
    expect(server.climbs).toEqual({ ana: { answers: ["DEU"], unranked: false }, bia: { answers: ["ARG"], unranked: false } });
  });

  it("who comes next takes on what was played signed out, out of the ranking", async () => {
    store.updatePathDays((days) => ({ ...days, owner: "ana" }));
    signIn(null);
    for (const id of ALL) give(id, { signedOut: true });
    signIn("bia");
    await pass();
    expect(server.climbs).toEqual({ bia: { answers: ALL, unranked: true } });
  });

  it("with two tabs open has each answer counted once", async () => {
    visit();
    await pass();
    const first = { store, climbs, page };
    // The second tab shares the storage, not the modules.
    const listeners = [...session.listeners];
    vi.resetModules();
    page = new EventTarget();
    vi.stubGlobal("window", page);
    store = await import("./path-store");
    climbs = await import("./climb-server");
    climbs.resumeClimbs();
    listeners.forEach((listener) => session.listeners.add(listener));
    visit();
    await pass();
    for (const id of ALL) {
      give(id);
      first.page.dispatchEvent(Object.assign(new Event("storage"), { key: "geolarium:climb-daily" }));
      await pass();
    }
    expect(first.store.readPathDays().days[DAY].answers).toEqual(ALL);
    expect(server.climbs.ana).toEqual({ answers: ALL, unranked: false });
    expect(server.history).toHaveLength(1);
  });
});
