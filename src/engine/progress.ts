import {
  applyEvent,
  cardKey,
  dailyEventId,
  deriveCards,
  isEvent,
  legacyEvents,
  type AnswerEvent,
  type Origin,
  type ProgressEvent,
  type Stamp,
} from "./events";
import type { Card } from "./leitner";
import { GUESS_LIMIT, roundOutcome } from "./overtime";
import { wonWithinLimit, type Round } from "./round";
import type { DailyMode, Facet } from "./types";

export { cardKey } from "./events";

/**
 * Everything the player has done, as saved in the browser. It carries a
 * version so later phases can migrate it (and send it to a server) safely.
 * Version 2 keeps an event log; version 1 kept only the cards.
 */
export const PROGRESS_VERSION = 2;

/**
 * Where this progress stands with the server copy of an account (see
 * `sync.ts`). It is saved with the log, so the two can never disagree.
 */
export type SyncState = {
  owner: string;
  /** Everything the server stored before this moment of its clock is here. Null until a first full read. */
  cursor: number | null;
  /** Ids of the events the server is not known to hold. */
  events: string[];
  /** Keys of the finished rounds the server is not known to hold. */
  rounds: string[];
  /** Rows of the server left out here for being malformed. */
  skipped: number;
};

export type Progress = {
  version: typeof PROGRESS_VERSION;
  /** Daily rounds by mode, then by day index. */
  daily: Record<DailyMode, Record<string, Round>>;
  /** Every answer, the source of truth for the cards. */
  events: ProgressEvent[];
  /** Leitner cards keyed by `${countryId}:${facet}`, derived from `events` and never saved. */
  cards: Record<string, Card>;
  /** Absent until an account adopts this progress. */
  sync?: SyncState;
};

/** What goes to storage: the cards are left out, since the log rebuilds them. */
export type SavedProgress = Omit<Progress, "cards">;

export function serializeProgress(progress: Progress): SavedProgress {
  const { version, daily, events, sync } = progress;
  return { version, daily, events, sync };
}

/** The skill each daily mode trains on the player's atlas. */
export const MODE_FACET: Record<DailyMode, Facet> = {
  hotcold: "location",
  flag: "flag",
};

export function emptyProgress(): Progress {
  return { version: PROGRESS_VERSION, daily: { hotcold: {}, flag: {} }, events: [], cards: {} };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** True for a round as saved; older saves may lack the hint count (see `withHints`). */
export function isRound(v: unknown): v is Round {
  return (
    isObject(v) &&
    typeof v.target === "string" &&
    Array.isArray(v.guesses) &&
    v.guesses.every((g) => typeof g === "string") &&
    (v.status === "playing" || v.status === "won" || v.status === "lost") &&
    (v.hints === undefined || (Number.isInteger(v.hints) && (v.hints as number) >= 0))
  );
}

/** Rounds saved before overtime have no hint count. */
export const withHints = (round: Round): Round => ({ ...round, hints: round.hints ?? 0 });

function isCard(v: unknown): v is Card {
  return isObject(v) && typeof v.box === "number" && typeof v.due === "number";
}

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

function isSyncState(v: unknown): v is SyncState {
  return (
    isObject(v) &&
    typeof v.owner === "string" &&
    (v.cursor === null || Number.isFinite(v.cursor)) &&
    isStrings(v.events) &&
    isStrings(v.rounds) &&
    Number.isInteger(v.skipped)
  );
}

function filterRecord<T>(v: unknown, keep: (x: unknown) => x is T): Record<string, T> {
  if (!isObject(v)) return {};
  return Object.fromEntries(Object.entries(v).filter(([, x]) => keep(x))) as Record<string, T>;
}

/**
 * Reads saved progress of any version, dropping whatever is malformed, so a
 * corrupted or hand-edited save never breaks the game. Version 1 cards become
 * legacy events that replay to the same cards.
 */
export function migrate(raw: unknown): Progress {
  const progress = emptyProgress();
  if (!isObject(raw) || (raw.version !== 1 && raw.version !== PROGRESS_VERSION)) return progress;
  const daily = isObject(raw.daily) ? raw.daily : {};
  for (const mode of Object.keys(progress.daily) as DailyMode[]) {
    const rounds = filterRecord(daily[mode], isRound);
    progress.daily[mode] = Object.fromEntries(Object.entries(rounds).map(([day, r]) => [day, withHints(r)]));
  }
  progress.events =
    raw.version === 1
      ? legacyEvents(filterRecord(raw.cards, isCard))
      : (Array.isArray(raw.events) ? raw.events : []).filter(isEvent);
  progress.cards = deriveCards(progress.events);
  if (isSyncState(raw.sync)) progress.sync = raw.sync;
  return progress;
}

export const roundKey = (mode: DailyMode, day: number) => `${mode}:${day}`;

/** Adds an event to the log and moves its card. */
export function appendEvent(progress: Progress, event: ProgressEvent): Progress {
  const key = cardKey(event.countryId, event.facet);
  return {
    ...progress,
    events: [...progress.events, event],
    cards: { ...progress.cards, [key]: applyEvent(progress.cards[key], event) },
    ...(progress.sync && { sync: { ...progress.sync, events: [...progress.sync.events, event.id] } }),
  };
}

/**
 * The answer a finished round gives on the mode's facet of its target: right
 * only for a win within the limit (which enters at box 2 at least); a win in
 * overtime or giving up is a miss.
 */
export function roundEvent(
  mode: DailyMode,
  round: Round,
  day: number,
  origin: Extract<Origin, "daily" | "free">,
  stamp: Stamp,
): AnswerEvent {
  return {
    kind: "answer",
    ...stamp,
    day,
    countryId: round.target,
    facet: MODE_FACET[mode],
    origin,
    correct: roundOutcome(round, GUESS_LIMIT[mode]) === "won",
  };
}

/**
 * Saves the state of a daily round. When the round has just ended, its answer
 * joins the log, once per mode and day (see `dailyEventId`); `at` is the time.
 */
export function saveDailyRound(progress: Progress, mode: DailyMode, day: number, round: Round, at: number): Progress {
  const previous = progress.daily[mode][day];
  const next: Progress = {
    ...progress,
    daily: { ...progress.daily, [mode]: { ...progress.daily[mode], [day]: round } },
  };
  const justEnded = round.status !== "playing" && previous?.status !== round.status;
  if (justEnded && next.sync) {
    next.sync = { ...next.sync, rounds: [...new Set([...next.sync.rounds, roundKey(mode, day)])] };
  }
  const id = dailyEventId(mode, day);
  if (!justEnded || progress.events.some((e) => e.id === id)) return next;
  return appendEvent(next, roundEvent(mode, round, day, "daily", { id, at }));
}

/**
 * Which days a streak counts: any day with a win ("won"; overtime keeps it,
 * giving up breaks it), or only days won within the limit ("perfect").
 */
export type StreakKind = "won" | "perfect";

export function wonDays(progress: Progress, modes: readonly DailyMode[], kind: StreakKind): Set<number> {
  const days = new Set<number>();
  for (const mode of modes) {
    for (const [day, round] of Object.entries(progress.daily[mode])) {
      const counts = kind === "perfect" ? wonWithinLimit(round, GUESS_LIMIT[mode]) : round.status === "won";
      if (counts) days.add(Number(day));
    }
  }
  return days;
}

/**
 * Consecutive days up to today. A day not played yet doesn't break the
 * streak until it is over, so it counts back from yesterday in that case.
 */
export function runUpTo(days: ReadonlySet<number>, today: number): number {
  let day = days.has(today) ? today : today - 1;
  let run = 0;
  while (days.has(day)) {
    run++;
    day--;
  }
  return run;
}

/** The most days in a row. */
export function longestRun(days: ReadonlySet<number>): number {
  let best = 0;
  let run = 0;
  [...days].sort((a, b) => a - b).forEach((day) => {
    run = days.has(day - 1) ? run + 1 : 1;
    best = Math.max(best, run);
  });
  return best;
}

export function currentStreak(progress: Progress, modes: readonly DailyMode[], today: number, kind: StreakKind = "won"): number {
  return runUpTo(wonDays(progress, modes, kind), today);
}

export function bestStreak(progress: Progress, modes: readonly DailyMode[], kind: StreakKind = "won"): number {
  return longestRun(wonDays(progress, modes, kind));
}

export type ModeStats = { played: number; won: number };

/** Finished daily rounds of a mode and how many were won. */
export function modeStats(progress: Progress, mode: DailyMode): ModeStats {
  const rounds = Object.values(progress.daily[mode]).filter((r) => r.status !== "playing");
  return { played: rounds.length, won: rounds.filter((r) => r.status === "won").length };
}
