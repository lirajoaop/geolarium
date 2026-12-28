import { createRng, hashString, shuffle } from "./random";
import type { DailyMode } from "./types";

/** Everyone's day turns over at midnight in Brasília. */
export const DAILY_TIME_ZONE = "America/Sao_Paulo";
/** Day 0 of the daily challenge. */
export const DAILY_EPOCH = "2026-01-01";

const MS_PER_DAY = 86_400_000;

/** One formatter per time zone: making one costs a slow phone several milliseconds. */
const formatters = new Map<string, Intl.DateTimeFormat>();

/** Calendar date (YYYY-MM-DD) of an instant in the given time zone. */
export function dateKey(date: Date, timeZone: string = DAILY_TIME_ZONE): string {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    formatters.set(timeZone, formatter);
  }
  return formatter.format(date);
}

function keyToUtc(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Whole days between the epoch and a YYYY-MM-DD key (negative before it). */
export function dayIndex(key: string): number {
  return Math.round((keyToUtc(key) - keyToUtc(DAILY_EPOCH)) / MS_PER_DAY);
}

/**
 * The country of the day for a mode. Each cycle of `ids.length` days walks a
 * seeded permutation, so no country repeats until every one has been played.
 */
export function dailyCountryId(ids: readonly string[], mode: DailyMode, day: number): string {
  const n = ids.length;
  const cycle = Math.floor(day / n);
  const position = ((day % n) + n) % n;
  const ordered = [...ids].sort();
  const permutation = shuffle(ordered, createRng(hashString(`${mode}:${cycle}`)));
  return permutation[position];
}

/** The number shown to players: day 0 of the epoch is challenge #1. */
export function challengeNumber(day: number): number {
  return day + 1;
}

/**
 * Milliseconds until the next daily challenge: until the calendar date changes
 * in the time zone, so a day made longer or shorter by daylight saving counts right.
 */
export function msUntilNextDay(now: Date, timeZone: string = DAILY_TIME_ZONE): number {
  const today = dateKey(now, timeZone);
  // The longest day has 25 hours. The date changes once in between, so halving finds the moment.
  let same = 0;
  let changed = 25 * 3_600_000;
  while (changed - same > 1) {
    const middle = Math.floor((same + changed) / 2);
    if (dateKey(new Date(now.getTime() + middle), timeZone) === today) same = middle;
    else changed = middle;
  }
  return changed;
}
