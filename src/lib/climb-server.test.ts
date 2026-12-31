import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adoptServerDay, type ServerClimb } from "@/engine/path-sync";
import type { PathDay } from "@/engine/path-days";

const session = vi.hoisted(() => ({ player: "ana" as string | null }));

vi.mock("./account", () => ({
  RETRY_MS: 10_000,
  LONGEST_RETRY_MS: 300_000,
  WAKE_MS: 100,
  SessionUnreachable: class SessionUnreachable extends Error {},
  isSignedIn: () => session.player !== null,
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

/** The daily server, by the rules of `daily.AnswerClimb`. */
const server = {
  prompts: PROMPTS,
  climbs: {} as Record<string, { answers: string[]; unranked: boolean }>,
  /** What the next requests get instead of an answer, in order; "lost" takes the answer and loses the reply. */
  failures: [] as ("offline" | "lost" | [status: number, error?: string])[],
  requests: [] as string[],
  open: true,
};

/** The device's storage, shared by its tabs. */
let storage: Map<string, string>;
let page: EventTarget;
let store: typeof import("./path-store");
let follow: typeof import("./climb-server").followClimb;

const climbOf = (player: string) => (server.climbs[player] ??= { answers: [], unranked: false });

async function answer(_url: string, init: RequestInit): Promise<Response> {
  const player = ((init.headers as Record<string, string>).Authorization ?? "").replace("Bearer ", "");
  const sent = init.body ? (JSON.parse(String(init.body)) as { prompts: string[]; answers: string[]; unranked: boolean }) : null;
  server.requests.push(sent ? `${player} ${sent.answers.join("+")}${sent.unranked ? " unranked" : ""}` : `${player} ?`);
  const failure = server.failures.shift();
  if (failure === "offline") throw new TypeError("Failed to fetch");
  const refuse = (status: number, error?: string) => new Response(error ? JSON.stringify({ error }) : "404 page not found", { status });
  if (Array.isArray(failure)) return refuse(...failure);
  if (!player) return refuse(401, "unauthorized");
  if (!server.open) return refuse(403, "closed");
  const mine = climbOf(player);
  if (sent) {
    if (sent.prompts.join() !== server.prompts.join()) return refuse(409, "other_questions");
    if (!mine.answers.slice(0, sent.answers.length).every((id, i) => sent.answers[i] === id)) return refuse(409, "answered");
    const added = sent.answers.length - mine.answers.length;
    if (added > 0) Object.assign(mine, { answers: sent.answers, unranked: mine.unranked || sent.unranked || added > 1 });
  }
  if (failure === "lost") throw new TypeError("Failed to fetch");
  const reply: ServerClimb = { prompts: server.prompts, answers: mine.answers, bands: mine.answers.map(() => 3), unranked: mine.unranked };
  return new Response(JSON.stringify(reply), { status: 200 });
}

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

const start = () =>
  follow(DAY, (climb) => {
    store.updatePathDays((now) => adoptServerDay(now, DAY, climb));
    return true;
  });

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-02T15:00:00Z"));
  vi.stubEnv("NEXT_PUBLIC_DAILY_API_URL", "http://daily.test");
  storage = new Map();
  page = new EventTarget();
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  });
  vi.stubGlobal("fetch", answer);
  Object.assign(server, { prompts: PROMPTS, climbs: {}, failures: [], requests: [], open: true });
  session.player = "ana";
  vi.resetModules();
  store = await import("./path-store");
  follow = (await import("./climb-server")).followClimb;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("a climb followed by the server", () => {
  it("reads it once, then sends each answer as it is given", async () => {
    start();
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
    start();
    await pass();
    expect(mine()).toMatchObject({ answers: ["DEU", "BRA"], flown: 2 });
    give("JPN");
    await pass();
    expect(server.climbs.ana).toEqual({ answers: ["DEU", "BRA", "JPN"], unranked: false });
  });

  it("brings in the answer another device gave first to the same question", async () => {
    start();
    await pass();
    give("ARG");
    await pass();
    climbOf("ana").answers = ["ARG", "DEU"];
    give("FRA");
    await pass();
    expect(mine()?.answers).toEqual(["ARG", "DEU"]);
    expect(server.climbs.ana).toEqual({ answers: ["ARG", "DEU"], unranked: false });
  });

  it("asks what happened to an answer whose reply was lost, and counts it once", async () => {
    start();
    await pass();
    server.failures = ["lost"];
    give("ARG");
    await pass();
    give("FRA");
    await pass(10_000);
    expect(server.climbs.ana).toEqual({ answers: ["ARG", "FRA"], unranked: false });
  });

  it("sends the answers of a dropped connection one at a time, so they still count", async () => {
    start();
    await pass();
    give("ARG");
    await pass();
    server.failures = Array(6).fill("offline");
    for (const id of ALL.slice(1)) {
      give(id);
      await pass();
    }
    expect(mine()?.answers).toEqual(ALL);
    await pass(10 * 60_000);
    expect(server.climbs.ana).toEqual({ answers: ALL, unranked: false });
  });

  it("leaves out of the ranking a climb begun without the server, or signed out", async () => {
    give("ARG");
    give("FRA");
    start();
    await pass();
    expect(server.climbs.ana).toEqual({ answers: ["ARG", "FRA"], unranked: true });

    store.updatePathDays((saved) => ({ ...saved, days: {} }));
    session.player = "bia";
    give("ARG", { signedOut: true });
    start();
    await pass();
    expect(server.climbs.bia).toEqual({ answers: ["ARG"], unranked: true });
  });

  it("sends the last answer even if the player leaves with the connection down", async () => {
    const stop = start();
    await pass();
    for (const id of ALL.slice(0, 4)) {
      give(id);
      await pass();
    }
    server.failures = ["offline", "offline"];
    give("USA");
    await pass();
    stop();
    await pass(10 * 60_000);
    expect(server.climbs.ana).toEqual({ answers: ALL, unranked: false });
  });

  it("stops at once when there is nothing left to send", async () => {
    server.failures = ["offline"];
    const stop = start();
    await pass();
    stop();
    await pass(60 * 60_000);
    expect(server.requests).toEqual(["ana ?"]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("a climb the server does not follow", () => {
  it("is played on, and joins a service that learns of it later", async () => {
    server.failures = Array(7).fill([404]);
    start();
    await pass();
    for (const id of ALL) {
      give(id);
      await pass();
    }
    expect(mine()?.answers).toEqual(ALL);
    expect(server.climbs).toEqual({});
    await pass(60 * 60_000);
    expect(server.climbs.ana).toEqual({ answers: ALL, unranked: true });
  });

  it("asks nothing more about a day that is over", async () => {
    server.open = false;
    vi.setSystemTime(new Date("2026-03-04T15:00:00Z"));
    start();
    await pass();
    for (const id of ALL) {
      give(id);
      await pass(60_000);
    }
    expect(mine()?.answers).toEqual(ALL);
    expect(server.requests).toEqual(["ana ?"]);
  });

  it("keeps the questions it began with when the server has others", async () => {
    server.prompts = [...PROMPTS.slice(0, 4), "q9"];
    server.failures = ["offline"];
    start();
    await pass();
    give("ARG");
    await pass();
    give("FRA");
    await pass(60 * 60_000);
    expect(mine()).toMatchObject({ prompts: PROMPTS, answers: ["ARG", "FRA"] });
    expect(server.climbs.ana?.answers).toEqual([]);
    expect(server.requests.length).toBeLessThan(5);
  });

  it("is not sent once the player signed out or another one signed in", async () => {
    start();
    await pass();
    give("ARG");
    await pass();
    session.player = null;
    give("FRA");
    await pass(60_000);
    session.player = "bia";
    give("JPN");
    await pass(60 * 60_000);
    expect(server.climbs).toEqual({ ana: { answers: ["ARG"], unranked: false } });
    expect(server.requests.filter((r) => !r.startsWith("ana"))).toEqual([]);
  });

  it("does not hammer a server that keeps refusing", async () => {
    server.failures = Array(500).fill([409, "answered"]);
    start();
    await pass();
    give("ARG");
    await pass(60 * 60_000);
    expect(server.requests.length).toBeLessThan(60);
  });
});
