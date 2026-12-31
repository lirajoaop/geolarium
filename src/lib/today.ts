"use client";

import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { dateKey, dayIndex, msUntilNextDay } from "@/engine/daily";

export function currentDay(): number {
  return dayIndex(dateKey(new Date()));
}

/**
 * Calls `onCheck` just after each midnight of the daily challenge. Timers
 * sleep in a hidden tab, so it is also called when the page comes back.
 */
export function subscribeDay(onCheck: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  function check() {
    clearTimeout(timer);
    timer = setTimeout(check, msUntilNextDay(new Date()) + 1000);
    onCheck();
  }
  timer = setTimeout(check, msUntilNextDay(new Date()) + 1000);
  document.addEventListener("visibilitychange", check);
  window.addEventListener("focus", check);
  return () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", check);
    window.removeEventListener("focus", check);
  };
}

/** Today's daily index; it turns over at midnight while the page is open. */
export function useToday(): number {
  return useSyncExternalStore(subscribeDay, currentDay, currentDay);
}

/**
 * The day of a daily round. It turns over at midnight only while the round is
 * untouched; one already begun keeps its day, so it can be finished after
 * midnight, for as long as its screen stays in view. The second value goes on
 * to today, or is null when already there.
 */
export function useHeldDay(isBegun: (day: number) => boolean): [day: number, toToday: (() => void) | null] {
  const today = useToday();
  const [day, setDay] = useState(today);
  if (day !== today && !isBegun(day)) setDay(today);
  // Next.js keeps the page the player leaves and runs this again when they return, before it is painted.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- coming back to a kept page is known only here
  useLayoutEffect(() => setDay(currentDay()), []);
  return [day, day === today ? null : () => setDay(today)];
}
