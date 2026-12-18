import type { HintFact } from "@/engine/round";
import type { GuessReply, ServerState } from "@/engine/server-round";
import type { DailyMode } from "@/engine/types";
import { accessToken } from "./account";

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

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let token = await accessToken();
  let response: Response;
  try {
    response = await send(method, path, body, token);
    // A token the server refuses (expired for good, or signed out elsewhere) must not block play: go on as anonymous.
    if (response.status === 401 && token && path.startsWith("/v1/daily/") && !path.startsWith("/v1/daily/state")) {
      token = null;
      response = await send(method, path, body, null);
    }
  } catch {
    throw new DailyApiError("offline");
  }
  if (response.ok) return (await response.json()) as T;
  const failure = (await response.json().catch(() => null)) as { error?: string } | null;
  const code = failure?.error as DailyFailure | undefined;
  throw new DailyApiError(code ?? STATUS_CODES[response.status] ?? "internal");
}

export const dailyApi = {
  guess: (mode: DailyMode, day: number, guess: string) =>
    call<GuessReply>("POST", "/v1/daily/guess", { mode, day, guess }),
  /** `hints` is how many the player will have after this one; a signed-in player's count is the server's own. */
  hint: (mode: DailyMode, day: number, hints: number) =>
    call<{ hints: HintFact[] }>("POST", "/v1/daily/hint", { mode, day, hints }).then((r) => r.hints),
  giveUp: (mode: DailyMode, day: number) =>
    call<{ status: "lost"; target: string }>("POST", "/v1/daily/giveup", { mode, day }),
  state: (mode: DailyMode, day: number) => call<ServerState>("GET", `/v1/daily/state?mode=${mode}&day=${day}`),
  /** The picture of the day's flag; it names no country. */
  flagUrl: (day: number) => `${DAILY_API_URL}/v1/daily/flag?day=${day}`,
};
