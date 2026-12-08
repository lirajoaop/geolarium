import { createRng, hashString, shuffle } from "./random";
import type { DailyMode } from "./types";

/** Everyone's day turns over at midnight in Brasília. */
export const DAILY_TIME_ZONE = "America/Sao_Paulo";
/** Day 0 of the daily challenge. */
export const DAILY_EPOCH = "2026-01-01";

const MS_PER_DAY = 86_400_000;

/** Calendar date (YYYY-MM-DD) of an instant in the given time zone. */
export function dateKey(date: Date, timeZone: string = DAILY_TIME_ZONE): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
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
