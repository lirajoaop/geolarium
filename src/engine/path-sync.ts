import { closePathDay, isDayOver, parsePathDay, withDay, type PathDay, type PathDays } from "./path-days";
import { PROMPTS_PER_ROUND, type PathAnswer } from "./prompts";

/**
 * The daily climb of a signed-in player, on the daily server and in the
 * history of the account. The browser has the questions and the right answers,
 * so it judges each answer at once and the server confirms behind it. While the
 * server takes a day, the climb it holds is the one that stands on every device,
 * and it writes that climb in the history once finished. A climb that never got
 * there goes to the history from the browser, once the day is closed.
 */

type Bands = PathAnswer["band"][];

/** A climb as the daily server holds it (`server/internal/api/climb.go`): the day's questions, and no answers before it begins. */
export type ServerClimb = { prompts: string[]; answers: string[]; bands: Bands; unranked: boolean };

const startsWith = <T>(list: readonly T[], start: readonly T[]) => start.every((v, i) => list[i] === v);
const equal = <T>(a: readonly T[], b: readonly T[]) => a.length === b.length && startsWith(a, b);

/** Whether the daily server may still take answers of a day: today's, and yesterday's of a climb it knows. */
export const isTakenDay = (day: number, today: number) => day === today || day === today - 1;

/** Whether the server holds another climb than this device: neither goes on from the other. */
export function isOtherClimb(local: PathDay | undefined, { prompts, answers }: ServerClimb): boolean {
  if (!local || !answers.length) return false;
  return !equal(local.prompts, prompts) || !(startsWith(local.answers, answers) || startsWith(answers, local.answers));
}

/**
 * The days once this device meets the server's climb of one. A climb the
 * server knows the start of goes on here, with the server's bands. Any other
 * gives way to the server's, even one finished here. Only a climb left halfway
 * on a day gone by does not win over a finished one: nobody can end it any more.
 */
export function adoptServerDay(saved: PathDays, day: number, server: ServerClimb, today = day): PathDays {
  const { prompts, answers, bands } = server;
  if (!answers.length) return saved;
  const local = saved.days[day];
  if (local && !isOtherClimb(local, server) && local.answers.length >= answers.length) {
    if (startsWith(local.bands, bands)) return saved;
    return withDay(saved, day, { ...local, bands: [...bands, ...local.bands.slice(bands.length)] });
  }
  if (local && isDayOver(local) && day < today && answers.length < PROMPTS_PER_ROUND) return closePathDay(saved, day);
  return withDay(saved, day, { prompts, answers, bands, flown: answers.length });
}

/**
 * The answers to send the server next, or null when it has them all or holds
 * another climb. They go one at a time, however many are waiting: several new
 * ones at once would leave the climb out of the ranking.
 */
export function answersToSend(local: PathDay | undefined, server: ServerClimb): string[] | null {
  const known = server.answers.length;
  if (!local || local.answers.length <= known) return null;
  if (!equal(local.prompts, server.prompts) || !startsWith(local.answers, server.answers)) return null;
  return local.answers.slice(0, known + 1);
}

/** A finished climb in the history of the account. */
export type RemoteClimb = { day: number; round: { prompts: string[]; answers: string[]; bands: Bands } };

/** The climbs of one read of the account's history (`pull_progress`). */
export type PulledClimbs = {
  rounds: RemoteClimb[];
  /** How many the history has, read or not. */
  total: number;
};

/**
 * Finished climbs for this device to send to the history, which is not known
 * to have them: those of the days closed to the daily server, or of any day
 * when `today` is null, on a site without one.
 */
export function pendingClimbs({ days }: PathDays, today: number | null): RemoteClimb[] {
  const isLeft = (day: number) => today === null || day < today - 1;
  return Object.entries(days)
    .filter(([key, day]) => isDayOver(day) && !day.synced && (day.closed || isLeft(Number(key))))
    .map(([day, { prompts, answers, bands }]) => ({ day: Number(day), round: { prompts, answers, bands } }));
}

function readClimb(raw: unknown): { key: string; day: PathDay } | null {
  const { day, round } = (raw ?? {}) as Partial<RemoteClimb>;
  if (!Number.isInteger(day) || day! < 0) return null;
  const parsed = parsePathDay({ ...round, flown: PROMPTS_PER_ROUND });
  return parsed && isDayOver(parsed) ? { key: String(day), day: { ...parsed, synced: true } } : null;
}

const heldClimbs = ({ days }: PathDays) => Object.values(days).filter((day) => day.synced).length;

/**
 * The days merged with climbs of the history, which win over this device's.
 * `whole` is a read of the whole history: a climb it lacks is pending again,
 * and what is left of the count is climbs this version can't read.
 */
export function mergeClimbs(saved: PathDays, { rounds, total }: PulledClimbs, whole: boolean): PathDays {
  const read = new Map(rounds.map(readClimb).flatMap((climb) => (climb ? [[climb.key, climb.day] as const] : [])));
  const days = { ...saved.days };
  let changed = false;
  const put = (key: string, day: PathDay) => {
    days[key] = day;
    changed = true;
  };
  for (const [key, remote] of read) {
    const local = days[key];
    const same = local && (["prompts", "answers", "bands"] as const).every((part) => equal<unknown>(local[part], remote[part]));
    if (!same) put(key, remote);
    else if (!local.synced) put(key, { ...local, synced: true });
  }
  if (whole) {
    for (const [key, day] of Object.entries(days)) if (day.synced && !read.has(key)) put(key, { ...day, synced: undefined });
  }
  const merged = changed ? { ...saved, days } : saved;
  const skipped = whole ? total - heldClimbs(merged) : (saved.skipped ?? 0);
  return skipped === (saved.skipped ?? 0) ? merged : { ...merged, skipped };
}

/** True when the days add up to every climb of the history. False means a read skipped some. */
export const hasEveryClimb = (saved: PathDays, total: number) => heldClimbs(saved) + (saved.skipped ?? 0) === total;

/** The days once the history took these climbs, or already had its own of those days. */
export function markSynced(saved: PathDays, climbs: readonly RemoteClimb[]): PathDays {
  const sent = new Set(climbs.map(({ day }) => String(day)));
  const days = Object.entries(saved.days).map(([key, day]) => [key, sent.has(key) ? { ...day, synced: true as const } : day] as const);
  return climbs.length ? { ...saved, days: Object.fromEntries(days) } : saved;
}
