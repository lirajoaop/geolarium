import { beforeEach, describe, expect, it, vi } from "vitest";
import { localSave } from "./local-save";

const KEY = "geolarium:test";
const parse = (raw: unknown) => (Array.isArray(raw) ? (raw as number[]) : []);

const stored = new Map<string, string>();
const storage = {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
};

beforeEach(() => {
  stored.clear();
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("localStorage", storage);
});

const storageEvent = (key: string | null) => window.dispatchEvent(Object.assign(new Event("storage"), { key }));

describe("a value kept in the browser", () => {
  it("keeps what another tab saved, even before hearing of it", () => {
    const [here, there] = [localSave(KEY, parse), localSave(KEY, parse)];
    expect([here.read(), there.read()]).toEqual([[], []]);
    there.update((list) => [...list, 1]);
    here.update((list) => [...list, 2]);
    expect(here.read()).toEqual([1, 2]);
    expect(JSON.parse(stored.get(KEY)!)).toEqual([1, 2]);
  });

  it("tells its listeners of changes made here and in other tabs", () => {
    const save = localSave(KEY, parse);
    const heard = vi.fn();
    const stop = save.subscribe(heard);
    save.update((list) => [...list, 1]);
    save.update((list) => list);
    expect(heard).toHaveBeenCalledTimes(1);
    stored.set(KEY, "[5]");
    storageEvent("another");
    expect(save.read()).toEqual([1]);
    storageEvent(KEY);
    expect(save.read()).toEqual([5]);
    // A change that comes to nothing still shows what the other tab had saved.
    stored.set(KEY, "[6]");
    save.update((list) => list);
    expect(save.read()).toEqual([6]);
    expect(heard).toHaveBeenCalledTimes(3);
    stored.clear();
    storageEvent(null);
    expect(save.read()).toEqual([]);
    stop();
    save.update(() => [7]);
    expect(heard).toHaveBeenCalledTimes(4);
  });

  it("reads a broken save as none", () => {
    stored.set(KEY, "{");
    expect(localSave(KEY, parse).read()).toEqual([]);
  });

  it("goes on without storage for as long as the page is open", () => {
    const refuse = () => {
      throw new Error("denied");
    };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse });
    const save = localSave(KEY, parse);
    save.update((list) => [...list, 1]);
    save.update((list) => [...list, 2]);
    expect(save.read()).toEqual([1, 2]);
    // Full storage: it can be read, not written.
    vi.stubGlobal("localStorage", { ...storage, setItem: refuse });
    save.update((list) => [...list, 3]);
    save.update((list) => [...list, 4]);
    expect(save.read()).toEqual([1, 2, 3, 4]);
  });
});
