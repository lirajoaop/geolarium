import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DailyApiError } from "./daily-api";
import { readUntilDone } from "./read-retry";

let page: EventTarget;
let tab: EventTarget & { visibilityState: string };

beforeEach(() => {
  vi.useFakeTimers();
  page = new EventTarget();
  tab = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", tab);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const offline = () => Promise.reject(new DailyApiError("offline"));
const comeBack = () => {
  page.dispatchEvent(new Event("online"));
  page.dispatchEvent(new Event("focus"));
  tab.dispatchEvent(new Event("visibilitychange"));
};

describe("readUntilDone", () => {
  it("reads once when the first read succeeds", async () => {
    const read = vi.fn(async () => {});
    readUntilDone(read);
    await pass(0);
    comeBack();
    await pass(60 * 60_000);
    expect(read).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ["online", () => page],
    ["focus", () => page],
    ["visibilitychange", () => tab],
  ])("reads again on %s, until it succeeds", async (event, target) => {
    const read = vi.fn(async () => {}).mockImplementationOnce(offline);
    readUntilDone(read);
    await pass(0);
    target().dispatchEvent(new Event(event));
    await pass(100);
    expect(read).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("makes one read of the events that arrive together, and none while hidden", async () => {
    const read = vi.fn(offline);
    readUntilDone(read);
    await pass(0);
    tab.visibilityState = "hidden";
    comeBack();
    await pass(100);
    expect(read).toHaveBeenCalledTimes(1);
    tab.visibilityState = "visible";
    comeBack();
    await pass(100);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("waits twice as long after each failure, up to five minutes", async () => {
    const read = vi.fn(offline);
    readUntilDone(read);
    await pass(0);
    let reads = 1;
    for (const seconds of [10, 20, 40, 80, 160, 300, 300]) {
      await pass(seconds * 1000 - 1);
      expect(read).toHaveBeenCalledTimes(reads);
      await pass(1);
      expect(read).toHaveBeenCalledTimes(++reads);
    }
  });

  it("reads one at a time, and again soon if the player came back meanwhile", async () => {
    const answer = Promise.withResolvers<void>();
    const read = vi.fn(async () => {}).mockImplementationOnce(() => answer.promise);
    readUntilDone(read);
    comeBack();
    await pass(60_000);
    expect(read).toHaveBeenCalledTimes(1);
    answer.reject(new DailyApiError("offline"));
    await pass(100);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it.each(["waiting", "reading"])("leaves no timer or listener when stopped while %s", async (moment) => {
    const answer = Promise.withResolvers<void>();
    const read = vi.fn(() => answer.promise);
    const stop = readUntilDone(read);
    if (moment === "waiting") {
      answer.reject(new DailyApiError("offline"));
      await pass(0);
      stop();
    } else {
      stop();
      answer.reject(new DailyApiError("offline"));
    }
    await pass(0);
    expect(vi.getTimerCount()).toBe(0);
    comeBack();
    await pass(60 * 60_000);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("gives up when the player is not authorized", async () => {
    const read = vi.fn(() => Promise.reject(new DailyApiError("unauthorized")));
    readUntilDone(read);
    await pass(0);
    comeBack();
    await pass(60 * 60_000);
    expect(read).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
