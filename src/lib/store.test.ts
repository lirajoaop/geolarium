import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnswerEvent } from "@/engine/events";
import { appendEvent } from "@/engine/progress";
import { startSync } from "@/engine/sync";

const KEY = "geolarium:progress";

type Store = typeof import("./store");
type Tab = Store & { window: EventTarget };

let storage: Map<string, string>;
let full: boolean;

/** A tab of its own over the browser's one storage. */
async function openTab(): Promise<Tab> {
  const window = new EventTarget();
  vi.stubGlobal("window", window);
  vi.resetModules();
  const store = await import("./store");
  store.readProgress();
  return { ...store, window };
}

/** The browser tells a tab, a moment later, that another one wrote. */
const tell = (tab: Tab, key: string | null = KEY) =>
  tab.window.dispatchEvent(Object.assign(new Event("storage"), { key }));

const answer = (id: string): AnswerEvent => ({
  kind: "answer",
  id,
  at: 1,
  day: 1,
  countryId: "BRA",
  facet: "flag",
  origin: "practice",
  correct: true,
});
const play = (tab: Tab, id: string) => tab.updateProgress((p) => appendEvent(p, answer(id)));
const ids = (tab: Tab) => tab.readProgress().events.map((e) => e.id).sort();
const savedIds = () => JSON.parse(storage.get(KEY)!).events.map((e: AnswerEvent) => e.id).sort();

beforeEach(() => {
  storage = new Map();
  full = false;
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error("QuotaExceededError");
      storage.set(key, value);
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("two tabs", () => {
  it("keep both answers when one saves before it heard of the other's", async () => {
    const [a, b] = [await openTab(), await openTab()];
    play(a, "a");
    play(b, "b");
    expect(savedIds()).toEqual(["a", "b"]);
    tell(a);
    expect(ids(a)).toEqual(["a", "b"]);
  });

  it("put back an answer the other wrote over at the same instant, and then stop writing", async () => {
    const [a, b] = [await openTab(), await openTab()];
    const empty = storage.get(KEY);
    play(a, "a");
    // Tab B read the storage before that write reached it.
    storage.delete(KEY);
    if (empty) storage.set(KEY, empty);
    play(b, "b");
    expect(savedIds()).toEqual(["b"]);

    tell(a);
    expect(savedIds()).toEqual(["a", "b"]);
    tell(b);
    expect(ids(b)).toEqual(["a", "b"]);
    const settled = storage.get(KEY);
    tell(a);
    tell(b);
    expect(storage.get(KEY)).toBe(settled);
  });

  it("redraw once for each change, and never for their own echo", async () => {
    const [a, b] = [await openTab(), await openTab()];
    const drawn = vi.fn();
    a.subscribeProgress(drawn);
    play(b, "b");
    tell(a);
    tell(a);
    expect(drawn).toHaveBeenCalledTimes(1);
  });

  it("redraw when a change that does nothing brought in the other's", async () => {
    const [a, b] = [await openTab(), await openTab()];
    const drawn = vi.fn();
    a.subscribeProgress(drawn);
    play(b, "b");
    a.updateProgress((p) => p);
    expect(ids(a)).toEqual(["b"]);
    expect(drawn).toHaveBeenCalledTimes(1);
  });

  it("do not bring one account's progress into another's", async () => {
    const [a, b] = [await openTab(), await openTab()];
    a.updateProgress((p) => startSync(p, "ana"));
    play(a, "a");
    storage.delete(KEY);
    tell(b);
    b.updateProgress((p) => startSync(p, "bia"));
    play(b, "b");
    tell(a);
    expect(ids(a)).toEqual(["b"]);
    expect(savedIds()).toEqual(["b"]);
  });
});

it("does not bring back progress the player cleared", async () => {
  const tab = await openTab();
  play(tab, "a");
  storage.clear();
  tell(tab, null);
  expect(ids(tab)).toEqual([]);
  expect(storage.has(KEY)).toBe(false);
});

it("does not bring it back either when another tab saved again before this one heard", async () => {
  const [a, b] = [await openTab(), await openTab()];
  play(a, "old");
  tell(b);
  storage.clear();
  tell(a, null);
  play(a, "new");
  tell(b, null);
  tell(b);
  expect(ids(b)).toEqual(["new"]);
  expect(savedIds()).toEqual(["new"]);
});

it("does not write over the save of a newer version just for having seen it", async () => {
  const tab = await openTab();
  play(tab, "a");
  const newer = JSON.stringify({ version: 99, events: [] });
  storage.set(KEY, newer);
  tell(tab);
  expect(storage.get(KEY)).toBe(newer);
});

it("keeps playing with the storage full, and saves everything once there is room", async () => {
  const tab = await openTab();
  full = true;
  play(tab, "a");
  expect(ids(tab)).toEqual(["a"]);
  full = false;
  play(tab, "b");
  expect(savedIds()).toEqual(["a", "b"]);
});
