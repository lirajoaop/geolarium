import { review, type Card } from "./leitner";
import { GUESS_LIMIT, roundOutcome } from "./overtime";
import { wonWithinLimit, type Round } from "./round";
import type { DailyMode, Facet } from "./types";

/**
 * Everything the player has done, as saved in the browser. It carries a
 * version so later phases can migrate it (and send it to a server) safely.
 */
export const PROGRESS_VERSION = 1;

export type Progress = {
  version: typeof PROGRESS_VERSION;
  /** Daily rounds by mode, then by day index. */
  daily: Record<DailyMode, Record<string, Round>>;
  /** Leitner cards keyed by `${countryId}:${facet}`. */
  cards: Record<string, Card>;
};

/** The skill each daily mode trains on the player's atlas. */
export const MODE_FACET: Record<DailyMode, Facet> = {
  hotcold: "location",
  flag: "flag",
  shape: "shape",
};

export function emptyProgress(): Progress {
  return { version: PROGRESS_VERSION, daily: { hotcold: {}, flag: {}, shape: {} }, cards: {} };
}

export const cardKey = (countryId: string, facet: Facet) => `${countryId}:${facet}`;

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

function filterRecord<T>(v: unknown, keep: (x: unknown) => x is T): Record<string, T> {
  if (!isObject(v)) return {};
  return Object.fromEntries(Object.entries(v).filter(([, x]) => keep(x))) as Record<string, T>;
}

/**
 * Reads saved progress of any version, dropping whatever is malformed, so a
 * corrupted or hand-edited save never breaks the game.
 */
export function migrate(raw: unknown): Progress {
  const progress = emptyProgress();
  if (!isObject(raw) || raw.version !== PROGRESS_VERSION) return progress;
  const daily = isObject(raw.daily) ? raw.daily : {};
  for (const mode of Object.keys(progress.daily) as DailyMode[]) {
    const rounds = filterRecord(daily[mode], isRound);
    progress.daily[mode] = Object.fromEntries(Object.entries(rounds).map(([day, r]) => [day, withHints(r)]));
  }
  progress.cards = filterRecord(raw.cards, isCard);
  return progress;
}

/** A win within the limit puts a new card straight into this box (back in 2 days). */
export const WIN_WITHIN_LIMIT_BOX = 2;

/**
 * The Leitner review a finished round gives the mode's facet of its target:
 * a win within the limit promotes it, to box 2 at least; a win in overtime or
 * giving up sends it back to box 1. Cards are unchanged while it is in play.
 */
export function reviewRound(
  cards: Readonly<Record<string, Card>>,
  mode: DailyMode,
  round: Round,
  today: number,
): Record<string, Card> {
  if (round.status === "playing") return { ...cards };
  const key = cardKey(round.target, MODE_FACET[mode]);
  const correct = roundOutcome(round, GUESS_LIMIT[mode]) === "won";
  return { ...cards, [key]: review(cards[key], correct, today, WIN_WITHIN_LIMIT_BOX) };
}

/**
 * Saves the state of a daily round. When the round has just ended, the
 * mode's facet of the target goes through `reviewRound`.
 */
export function saveDailyRound(progress: Progress, mode: DailyMode, day: number, round: Round): Progress {
  const previous = progress.daily[mode][day];
  const next: Progress = {
    ...progress,
    daily: { ...progress.daily, [mode]: { ...progress.daily[mode], [day]: round } },
  };
  const justEnded = round.status !== "playing" && previous?.status !== round.status;
  if (justEnded) next.cards = reviewRound(progress.cards, mode, round, day);
  return next;
}

/**
 * Which days a streak counts: any day with a win ("won"; overtime keeps it,
 * giving up breaks it), or only days won within the limit ("perfect").
 */
export type StreakKind = "won" | "perfect";

function wonDays(progress: Progress, modes: readonly DailyMode[], kind: StreakKind): Set<number> {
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
 * Consecutive days won up to today. A day not played yet doesn't break the
 * streak until it is over, so it counts back from yesterday in that case.
 */
export function currentStreak(
  progress: Progress,
  modes: readonly DailyMode[],
  today: number,
  kind: StreakKind = "won",
): number {
  const days = wonDays(progress, modes, kind);
  let day = days.has(today) ? today : today - 1;
  let streak = 0;
  while (days.has(day)) {
    streak++;
    day--;
  }
  return streak;
}

export function bestStreak(progress: Progress, modes: readonly DailyMode[], kind: StreakKind = "won"): number {
  const days = [...wonDays(progress, modes, kind)].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  days.forEach((day, i) => {
    run = i > 0 && days[i - 1] === day - 1 ? run + 1 : 1;
    best = Math.max(best, run);
  });
  return best;
}

export type ModeStats = { played: number; won: number };

/** Finished daily rounds of a mode and how many were won. */
export function modeStats(progress: Progress, mode: DailyMode): ModeStats {
  const rounds = Object.values(progress.daily[mode]).filter((r) => r.status !== "playing");
  return { played: rounds.length, won: rounds.filter((r) => r.status === "won").length };
}
