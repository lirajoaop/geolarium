"use client";

import { useSyncExternalStore } from "react";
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
