import { flyPath, parseSavedPath, type SavedPath } from "./path-save";
import { altitude, answerPrompt, BANDS, PROMPTS_PER_ROUND, type Band, type PathAnswer, type PathRound, type Prompt } from "./prompts";

/**
 * The daily climb of one day. It keeps the questions it was played with and
 * how rare each answer was, so a change in the data never rewrites a past day,
 * and its height is known without the data.
 */
export type PathDay = SavedPath & {
  bands: PathAnswer["band"][];
  /** Some answer was given signed out: the climb does not count in the ranking of the groups. */
  signedOut?: true;
  /** The history of the account has it (see `path-sync.ts`). */
  synced?: true;
  /** The daily server has no more to do with it: the day was over before it heard of the first answer, or it kept another climb, left halfway. */
  closed?: true;
};

/** Every daily climb begun on this device, by day index. An untouched day has none. */
export type PathDays = {
  version: 1;
  days: Record<string, PathDay>;
  /** The account they belong to; absent while no account has signed in on this device. */
  owner?: string;
  /** Climbs in the history of the account that this version of the game can't read. */
  skipped?: number;
};

export const NO_DAYS: PathDays = { version: 1, days: {} };

const isBand = (v: unknown): v is PathAnswer["band"] => v === null || (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= BANDS);

export function parsePathDay(raw: unknown): PathDay | null {
  const path = parseSavedPath(raw);
  if (!path) return null;
  const { bands, signedOut, synced, closed } = raw as Record<string, unknown>;
  if (!Array.isArray(bands) || bands.length !== path.answers.length || !bands.every(isBand)) return null;
  return { ...path, bands, ...(signedOut === true && { signedOut }), ...(synced === true && { synced }), ...(closed === true && { closed }) };
}

/** Reads the days back, leaving out the malformed ones. */
export function parsePathDays(raw: unknown): PathDays {
  if (typeof raw !== "object" || raw === null) return NO_DAYS;
  const { version, days, owner, skipped } = raw as Record<string, unknown>;
  if (version !== NO_DAYS.version || typeof days !== "object" || days === null || (owner !== undefined && typeof owner !== "string")) return NO_DAYS;
  const read = Object.entries(days).flatMap(([day, value]) => {
    const parsed = /^\d+$/.test(day) ? parsePathDay(value) : null;
    return parsed ? [[day, parsed] as const] : [];
  });
  return {
    version: 1,
    days: Object.fromEntries(read),
    ...(owner !== undefined && { owner }),
    ...(Number.isInteger(skipped) && skipped !== 0 && { skipped: skipped as number }),
  };
}

/**
 * The days as `owner` plays on. Those from before any sign-in join the
 * account. Of another account's, the ones played signed out that its history
 * lacks join it too, in play or over, and stay out of the ranking: whoever
 * plays next here saw their answers. The rest is dropped, and the daily server
 * and the history give that player back what they have of it.
 */
export function claimPathDays(saved: PathDays, owner: string | undefined): PathDays {
  if (!owner || saved.owner === owner) return saved;
  if (!saved.owner) return { ...saved, owner };
  const left = Object.entries(saved.days).filter(([, day]) => day.signedOut && !day.synced);
  return { version: 1, days: withoutAccount(left), owner };
}

/** Days with nothing of what an account's servers said of them. */
const withoutAccount = (days: [string, PathDay][]) => Object.fromEntries(days.map(([key, day]) => [key, { ...day, synced: undefined, closed: undefined }]));

/** The days of an erased account, free for the next one to adopt whole: there is no history of them any more. */
export function releasePathDays({ days }: PathDays): PathDays {
  return { version: 1, days: withoutAccount(Object.entries(days)) };
}

/** Whether the five questions of the day were answered. */
export const isDayOver = (day: PathDay) => day.answers.length === PROMPTS_PER_ROUND;

/** Height reached on the day so far. */
export const dayHeight = (day: PathDay) => altitude(day.bands.map((band) => ({ band })));

/** A question the data no longer asks, still to be read in a finished round. */
function retiredPrompt(id: string): Prompt {
  const [kind, value = ""] = id.split(":");
  return { id, kind: kind as Prompt["kind"], value, answers: [] };
}

/** The round of a day, or null when the data lacks a country it answered or a question of a round not over yet. */
export function restorePathDay(day: PathDay, prompts: ReadonlyMap<string, Prompt>, countryIds: ReadonlySet<string>): PathRound | null {
  if (!day.answers.every((id) => countryIds.has(id))) return null;
  if (!isDayOver(day) && !day.prompts.every((id) => prompts.has(id))) return null;
  return {
    prompts: day.prompts.map((id) => prompts.get(id) ?? retiredPrompt(id)),
    answers: day.answers.map((countryId, i) => ({ countryId, band: day.bands[i] })),
  };
}

/**
 * Answers the current question of `round`, the round as the player sees it.
 * Nothing changes when the save has moved on without that screen (another
 * tab), or while the last answer is still to be flown.
 */
export function answerPathDay(saved: PathDays, day: number, round: PathRound, countryId: string, signedOut = false): PathDays {
  const now = saved.days[day];
  if ((now?.answers.length ?? 0) !== round.answers.length || (now && now.flown < now.answers.length)) return saved;
  const next = answerPrompt(round, countryId);
  if (next === round) return saved;
  return withDay(saved, day, {
    prompts: next.prompts.map((p) => p.id),
    answers: next.answers.map((a) => a.countryId),
    bands: next.answers.map((a) => a.band),
    flown: round.answers.length,
    ...((signedOut || now?.signedOut) && { signedOut: true }),
    ...(now?.closed && { closed: true }),
  });
}

/** The player has seen the last result of the day: the balloon flies for it. */
export function flyPathDay(saved: PathDays, day: number): PathDays {
  const now = saved.days[day];
  const next = now && flyPath(now);
  return next === now ? saved : withDay(saved, day, next);
}

export const withDay = (saved: PathDays, day: number, value: PathDay): PathDays => ({ ...saved, days: { ...saved.days, [day]: value } });

/** Notes that the daily server takes no answers of a day. */
export function closePathDay(saved: PathDays, day: number): PathDays {
  const now = saved.days[day];
  return !now || now.closed ? saved : withDay(saved, day, { ...now, closed: true });
}

/** Leaves a day out, to begin it again. */
export function withoutPathDay(saved: PathDays, day: number): PathDays {
  return { ...saved, days: Object.fromEntries(Object.entries(saved.days).filter(([key]) => key !== String(day))) };
}

/** Every climb begun, finished or not, oldest first. */
export const climbsByDay = ({ days }: PathDays) =>
  Object.entries(days)
    .map(([key, climb]) => ({ day: Number(key), climb }))
    .sort((a, b) => a.day - b.day);

/** The countries a day got right, in the order they were answered. */
export const rightAnswers = ({ answers, bands }: PathDay) => answers.filter((_, i) => bands[i] !== null);

/** Days with the climb finished; the perfect ones took five right answers. */
export function climbedDays({ days }: PathDays, perfect = false): Set<number> {
  const over = Object.entries(days).filter(([, day]) => isDayOver(day) && !(perfect && day.bands.includes(null)));
  return new Set(over.map(([day]) => Number(day)));
}

/** The finished daily climbs, summed up for the stats panel. */
export type PathStats = {
  played: number;
  /** Heights in metres; null before the first climb. */
  averageHeight: number | null;
  bestHeight: number | null;
  /** Answers of each band, the commonest first. */
  bands: Record<Band, number>;
  missed: number;
};

export function pathStats({ days }: PathDays): PathStats {
  const over = Object.values(days).filter(isDayOver);
  const heights = over.map(dayHeight);
  const answers = over.flatMap((day) => day.bands);
  const count = (band: PathAnswer["band"]) => answers.filter((b) => b === band).length;
  return {
    played: over.length,
    averageHeight: heights.length ? Math.round(heights.reduce((a, b) => a + b, 0) / heights.length) : null,
    bestHeight: heights.length ? Math.max(...heights) : null,
    bands: { 1: count(1), 2: count(2), 3: count(3), 4: count(4), 5: count(5) },
    missed: count(null),
  };
}
