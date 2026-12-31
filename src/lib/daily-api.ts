import type { ServerClimb } from "@/engine/path-sync";
import type { HintFact } from "@/engine/round";
import type { GuessReply, ServerState } from "@/engine/server-round";
import type { DailyMode } from "@/engine/types";
import { accessToken, isSignedIn, refreshedAccessToken, SessionUnreachable, watchAccount } from "./account";

/**
 * The daily server. With its address set, the daily challenge is played
 * through it: the answer never reaches the browser. Without it the game keeps
 * the local daily of before, so the site works until the server is deployed.
 */
export const DAILY_API_URL = process.env.NEXT_PUBLIC_DAILY_API_URL?.replace(/\/$/, "");
export const SERVER_DAILY = Boolean(DAILY_API_URL);

export type DailyFailure =
  | "offline"
  | "closed"
  | "repeated"
  | "finished"
  | "no_hint"
  /** An answer of a climb the server already has another for. */
  | "answered"
  /** A climb with other questions than the ones the server has for the day. */
  | "other_questions"
  | "rate_limited"
  | "unauthorized"
  | "bad_request"
  | "internal";

/** Why a request about groups was refused (`server/internal/api/groups.go`). */
export type GroupFailure = "no_group" | "no_member" | "bad_name" | "not_owner" | "no_nickname" | "group_full" | "too_many_groups";

export type ApiFailure = DailyFailure | GroupFailure;

export class DailyApiError extends Error {
  constructor(readonly code: ApiFailure) {
    super(code);
  }
}

/**
 * True when the server refused a day that is over: it has no round of this
 * player there, and gets one only from a move. A day still to come is refused
 * only until it begins.
 */
export function isOver(error: unknown, day: number, today: number): boolean {
  return error instanceof DailyApiError && error.code === "closed" && day < today;
}

const STATUS_CODES: Record<number, DailyFailure> = { 400: "bad_request", 401: "unauthorized", 403: "closed", 429: "rate_limited" };

/** How long a read goes without an answer before it counts as offline. A move has no limit: it may have been taken. */
const READ_MS = 15_000;

/** With no request for this long, the connection to the server may have closed. */
const IDLE_MS = 20_000;
let lastRequest = -Infinity;

/** Opens the connection ahead of the player's move, so the move does not wait for it. */
export function warmUp(idleMs = IDLE_MS) {
  if (!SERVER_DAILY || performance.now() - lastRequest < idleMs) return;
  lastRequest = performance.now();
  fetch(`${DAILY_API_URL}/healthz`).catch(() => {});
}

/** How often an open round checks the connection. With `IDLE_MS` it is never idle for over 30 s; at 50 s it was seen closed. */
const KEEP_MS = 10_000;
/** Coming back fires several events at once; one request answers them all. */
const BACK_MS = 1_000;

/**
 * Keeps the connection open while the page is in view: some networks take
 * seconds to find the server's address again. A page that comes back asks at
 * once, since its connection may have closed meanwhile. Returns what stops it.
 */
export function keepWarm(): () => void {
  const inView = () => document.visibilityState === "visible";
  const check = () => {
    if (inView()) warmUp();
  };
  const onBack = () => {
    if (inView()) warmUp(BACK_MS);
  };
  check();
  const timer = setInterval(check, KEEP_MS);
  window.addEventListener("online", onBack);
  window.addEventListener("focus", onBack);
  document.addEventListener("visibilitychange", onBack);
  return () => {
    clearInterval(timer);
    window.removeEventListener("online", onBack);
    window.removeEventListener("focus", onBack);
    document.removeEventListener("visibilitychange", onBack);
  };
}

/**
 * A header or an option here may cost each request a second trip to the server, the CORS preflight:
 * - signed out, the body goes as plain text, which needs none;
 * - with "cache: no-store" Chrome repeats it every time. The server's answers already forbid caching.
 */
async function send(method: string, path: string, body: unknown, token: string | null): Promise<Response> {
  lastRequest = performance.now();
  return fetch(`${DAILY_API_URL}${path}`, {
    method,
    headers: token
      ? { ...(body === undefined ? {} : { "Content-Type": "application/json" }), Authorization: `Bearer ${token}` }
      : {},
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: method === "GET" ? AbortSignal.timeout(READ_MS) : undefined,
  });
}

/** Asks for a token, null when there is none; an unreachable auth server reads as offline. */
async function ask(token: () => Promise<string | null>): Promise<string | null> {
  try {
    return await token();
  } catch (error) {
    if (error instanceof SessionUnreachable) throw new DailyApiError("offline");
    throw error;
  }
}

/** An answer that stopped halfway is no answer; one that is not JSON is the server's fault. */
function cutShort(error: unknown): never {
  throw error instanceof SyntaxError ? error : new DailyApiError("offline");
}

/** One request to the daily server, as the signed-in player when there is one. */
export async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  // A signed-in device never plays anonymous: its round would split between
  // the server and this device. With no token it renews one, or stops.
  const signedIn = isSignedIn();
  const accountChanged = watchAccount();
  /** One player's request is not repeated as another, nor its answer saved in the other's progress. */
  const checkPlayer = () => {
    if (signedIn && accountChanged()) throw new DailyApiError("offline");
  };
  const token = signedIn ? ((await ask(accessToken)) ?? (await ask(refreshedAccessToken))) : null;
  if (signedIn && !token) throw new DailyApiError("unauthorized");
  let response: Response;
  try {
    response = await send(method, path, body, token);
    // A refused token is renewed once, and never replaced by no token.
    if (response.status === 401 && token) {
      checkPlayer();
      const renewed = await ask(refreshedAccessToken);
      checkPlayer();
      if (renewed) response = await send(method, path, body, renewed);
    }
  } catch {
    throw new DailyApiError("offline");
  }
  if (response.ok) {
    const reply = (response.status === 204 ? undefined : await response.json().catch(cutShort)) as T;
    checkPlayer();
    return reply;
  }
  const failure = (await response.json().catch(() => null)) as { error?: string } | null;
  const code = failure?.error as ApiFailure | undefined;
  throw new DailyApiError(code ?? STATUS_CODES[response.status] ?? "internal");
}

/**
 * `prior` is how many guesses this device holds before the move. A signed-in
 * round the server saw only part of (begun signed out, say) is then left out
 * of the sync, so it cannot replace the round kept here.
 */
export const dailyApi = {
  guess: (mode: DailyMode, day: number, guess: string, prior: number) =>
    call<GuessReply>("POST", "/v1/daily/guess", { mode, day, guess, prior }),
  /** `hints` is how many the player will have after this one; a signed-in player's count is the server's own, and one it already counts is given again for free. */
  hint: (mode: DailyMode, day: number, hints: number, prior: number) =>
    call<{ hints: HintFact[] }>("POST", "/v1/daily/hint", { mode, day, hints, prior }).then((r) => r.hints),
  giveUp: (mode: DailyMode, day: number, prior: number) =>
    call<{ status: "lost"; target: string }>("POST", "/v1/daily/giveup", { mode, day, prior }),
  /** A signed-in player's climb of a day; a signed-out one has none on the server. */
  climb: (day: number) => call<ServerClimb>("GET", `/v1/daily/climb?day=${day}`),
  /** Sends the climb as it is after a new answer. The same one again changes nothing. */
  answerClimb: (climb: { day: number; prompts: string[]; answers: string[]; unranked: boolean }) =>
    call<ServerClimb>("POST", "/v1/daily/climb", climb),
  state: (mode: DailyMode, day: number) => call<ServerState>("GET", `/v1/daily/state?mode=${mode}&day=${day}`),
  /** The picture of the day's flag; it names no country. */
  flagUrl: (day: number) => `${DAILY_API_URL}/v1/daily/flag?day=${day}`,
};
