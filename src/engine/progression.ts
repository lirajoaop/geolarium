import { applyEvent, cardKey, compareEvents, isPracticeOnly, type ProgressEvent } from "./events";
import { isMastered, type Card } from "./leitner";
import { isDayOver, type PathDay, type PathDays } from "./path-days";

/**
 * Experience and level, derived from the event log like the cards: every box
 * a card climbs is worth XP, mastering it once is worth a bonus, a daily win
 * within the limit adds a little more, and a right answer that is only
 * practice adds a token. The daily climbs, which leave no events, pay for each
 * right answer by its rarity and for being finished. A miss never takes XP away.
 */
export const XP = {
  /** Per box a card climbs. */
  box: 10,
  /** The first time a card reaches the mastered box. */
  mastery: 50,
  /** A daily round won within the limit. */
  dailyWin: 20,
  /** A right atlas answer on a card that isn't due (only practice). */
  practice: 2,
  /** A daily climb finished, whatever its height. */
  climb: 10,
  /** Per band of each right answer of a daily climb, finished or not. */
  climbBand: 4,
} as const;

/** XP a daily climb is worth so far. */
export const climbXp = (day: PathDay): number =>
  XP.climbBand * day.bands.reduce<number>((sum, band) => sum + (band ?? 0), 0) + (isDayOver(day) ? XP.climb : 0);

/** XP of the event log and the daily climbs together, and what each event earned, by id. Replays the log in order. */
export function deriveXp(events: readonly ProgressEvent[], climbs: PathDays): { total: number; byId: Map<string, number> } {
  const cards: Record<string, Card> = {};
  const mastered = new Set<string>();
  const byId = new Map<string, number>();
  let total = Object.values(climbs.days).reduce((sum, day) => sum + climbXp(day), 0);
  for (const event of [...events].sort(compareEvents)) {
    const key = cardKey(event.countryId, event.facet);
    const before = cards[key];
    const after = applyEvent(before, event);
    cards[key] = after;
    let xp = 0;
    if (event.kind === "legacy") {
      // A card carried over from version 1 counts as if it had climbed to its box.
      xp += XP.box * event.box;
    } else if (event.correct) {
      if (before && isPracticeOnly(before, event.origin, event.day)) xp += XP.practice;
      else xp += XP.box * Math.max(0, after.box - (before?.box ?? 0));
      if (event.origin === "daily") xp += XP.dailyWin;
    }
    if (isMastered(after) && !mastered.has(key)) {
      mastered.add(key);
      xp += XP.mastery;
    }
    if (xp) byId.set(event.id, xp);
    total += xp;
  }
  return { total, byId };
}

/** XP needed to go from level `n` to `n + 1`. */
export const levelCost = (n: number) => 100 + 25 * (n - 1);

export type Level = {
  level: number;
  /** XP earned inside the current level. */
  into: number;
  /** XP the current level takes to complete. */
  needed: number;
};

/** The level a total of XP reaches; everyone starts at level 1. */
export function levelOf(xp: number): Level {
  let level = 1;
  let rest = Math.max(0, xp);
  while (rest >= levelCost(level)) {
    rest -= levelCost(level);
    level++;
  }
  return { level, into: rest, needed: levelCost(level) };
}
