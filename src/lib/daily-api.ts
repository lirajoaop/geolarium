import type { HintFact } from "@/engine/round";
import type { GuessReply, ServerState } from "@/engine/server-round";
import type { DailyMode } from "@/engine/types";
import { accessToken, isSignedIn, refreshedAccessToken, SessionUnreachable, watchSignIn } from "./account";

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
  | "rate_limited"
  | "unauthorized"
  | "bad_request"
  | "internal";

export class DailyApiError extends Error {
  constructor(readonly code: DailyFailure) {
    super(code);
  }
}

const STATUS_CODES: Record<number, DailyFailure> = { 400: "bad_request", 401: "unauthorized", 403: "closed", 429: "rate_limited" };

async function send(method: string, path: string, body: unknown, token: string | null): Promise<Response> {
  return fetch(`${DAILY_API_URL}${path}`, {
    method,
    cache: "no-store",
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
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

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  // A signed-in device never plays anonymous: its round would split between
  // the server and this device. With no token it renews one, or stops.
  const signedIn = isSignedIn();
  const sameSignIn = watchSignIn();
  /** One player's request is not repeated as another, nor its answer saved in the other's progress. */
  const checkPlayer = () => {
    if (signedIn && !sameSignIn()) throw new DailyApiError("offline");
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
      if (renewed) checkPlayer();
      if (renewed) response = await send(method, path, body, renewed);
    }
  } catch {
    throw new DailyApiError("offline");
  }
  if (response.ok) {
    const reply = (await response.json()) as T;
    checkPlayer();
    return reply;
  }
  const failure = (await response.json().catch(() => null)) as { error?: string } | null;
  const code = failure?.error as DailyFailure | undefined;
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
  /** `hints` is how many the player will have after this one; a signed-in player's count is the server's own. */
  hint: (mode: DailyMode, day: number, hints: number, prior: number) =>
    call<{ hints: HintFact[] }>("POST", "/v1/daily/hint", { mode, day, hints, prior }).then((r) => r.hints),
  giveUp: (mode: DailyMode, day: number, prior: number) =>
    call<{ status: "lost"; target: string }>("POST", "/v1/daily/giveup", { mode, day, prior }),
  state: (mode: DailyMode, day: number) => call<ServerState>("GET", `/v1/daily/state?mode=${mode}&day=${day}`),
  /** The picture of the day's flag; it names no country. */
  flagUrl: (day: number) => `${DAILY_API_URL}/v1/daily/flag?day=${day}`,
};
