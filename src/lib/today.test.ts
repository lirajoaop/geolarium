import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentDay, subscribeDay } from "./today";

/** 23:59:50 in Brasília, ten seconds before the day turns over. */
const BEFORE_MIDNIGHT = new Date("2026-12-24T02:59:50Z");
const HOUR = 3_600_000;

let page: EventTarget;
let screen: EventTarget;

beforeEach(() => {
  vi.useFakeTimers({ now: BEFORE_MIDNIGHT });
  page = new EventTarget();
  screen = new EventTarget();
  vi.stubGlobal("document", page);
  vi.stubGlobal("window", screen);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("subscribeDay", () => {
  it("checks the day right after midnight, and after the next one", () => {
    const before = currentDay();
    const days: number[] = [];
    const stop = subscribeDay(() => days.push(currentDay()));
    vi.advanceTimersByTime(9_000);
    expect(days).toEqual([]);
    vi.advanceTimersByTime(3_000);
    expect(days).toEqual([before + 1]);
    vi.advanceTimersByTime(24 * HOUR);
    expect(days).toEqual([before + 1, before + 2]);
    stop();
  });

  // A hidden tab may sleep through midnight without its timer firing.
  it("checks the day when the page comes back", () => {
    const before = currentDay();
    const days: number[] = [];
    const stop = subscribeDay(() => days.push(currentDay()));
    vi.setSystemTime(BEFORE_MIDNIGHT.getTime() + 8 * HOUR);
    page.dispatchEvent(new Event("visibilitychange"));
    screen.dispatchEvent(new Event("focus"));
    expect(days).toEqual([before + 1, before + 1]);
    stop();
  });

  it("stops checking once unsubscribed", () => {
    const check = vi.fn();
    subscribeDay(check)();
    vi.advanceTimersByTime(48 * HOUR);
    page.dispatchEvent(new Event("visibilitychange"));
    screen.dispatchEvent(new Event("focus"));
    expect(check).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
