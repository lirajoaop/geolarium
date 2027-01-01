import type { Gender } from "@/engine/profile";
import type { Daily } from "@/engine/dailies";
import { syncNow } from "./account";
import { call, DAILY_API_URL, DailyApiError, type ApiFailure } from "./daily-api";

/** The ranking among friends needs both an account and the daily server, which scores the rounds. */
export const GROUPS_ENABLED = Boolean(
  DAILY_API_URL && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
);

export const GROUP_NAME_MIN = 2;
export const GROUP_NAME_MAX = 40;

export type Group = {
  id: string;
  name: string;
  code: string;
  members: number;
  /** Whether the player runs the group: removes members and changes the invite. */
  owner: boolean;
};

/** What a code leads to; `joined` for a player already in the group. */
export type Invite = { name: string; members: number; joined: boolean };

export type Period = "day" | "week";

/**
 * A finished round of today: its points and the guesses it took or, for a climb, how high it got, in metres.
 * All null while the mode is closed to the player asking, and for a round left out of the ranking.
 */
export type TodayRound = { points: number | null; guesses: number | null; height?: number | null };

export type BoardRow = {
  id: string;
  nickname: string | null;
  title: string | null;
  gender: Gender | null;
  you: boolean;
  owner: boolean;
  /** Shared by members with the same points. */
  position: number;
  points: number;
  /** The rounds the member finished today, in the board of the day only; missing when there are none. */
  rounds?: Partial<Record<Daily, TodayRound>>;
};

export type Board = {
  period: Period;
  today: number;
  /** Whether the player asking has finished each of today's challenges: until then its points are left out. A service from before the climb does not list it. */
  open: Partial<Record<Daily, boolean>>;
  members: BoardRow[];
};

/** Runs `enter`, which needs the player's nickname on the server: one just chosen may still be on its way. */
async function withNickname<T>(enter: () => Promise<T>): Promise<T> {
  try {
    return await enter();
  } catch (error) {
    if (failureOf(error) !== "no_nickname") throw error;
    await syncNow();
    return enter();
  }
}

const segment = encodeURIComponent;

export const groupsApi = {
  list: () => call<{ groups: Group[] }>("GET", "/v1/groups").then((r) => r.groups),
  create: (name: string) => withNickname(() => call<Group>("POST", "/v1/groups", { name })),
  invite: (code: string) => call<Invite>("GET", `/v1/invites/${segment(code)}`),
  /** Joins the group; joining again only brings it back. */
  join: (code: string) => withNickname(() => call<Group>("POST", `/v1/invites/${segment(code)}`)),
  board: (id: string, period: Period) => call<Board>("GET", `/v1/groups/${segment(id)}/ranking?period=${period}`),
  leave: (id: string) => call<void>("DELETE", `/v1/groups/${segment(id)}/members/me`),
  remove: (id: string, member: string) => call<Group>("DELETE", `/v1/groups/${segment(id)}/members/${segment(member)}`),
  changeCode: (id: string) => call<Group>("POST", `/v1/groups/${segment(id)}/code`),
};

export const failureOf = (error: unknown): ApiFailure => (error instanceof DailyApiError ? error.code : "internal");

/** The code in what a player typed or pasted: the code itself, its link, or the whole message that carries the link. */
export function codeIn(typed: string): string {
  const code = [...typed.matchAll(/\/(?:grupo|group)\/([^\s/?#]+)/g)].at(-1)?.[1] ?? typed.trim();
  try {
    return decodeURIComponent(code);
  } catch {
    return code;
  }
}
