import { afterEach, beforeEach, expect, it, vi } from "vitest";

const KEY = "geolarium:profile";

type Tab = typeof import("./profile") & { window: EventTarget };

let storage: Map<string, string>;
let full: boolean;

/** A tab of its own over the browser's one storage. */
async function openTab(): Promise<Tab> {
  const window = new EventTarget();
  vi.stubGlobal("window", window);
  vi.resetModules();
  const profile = await import("./profile");
  profile.readProfile();
  return { ...profile, window };
}

const tell = (tab: Tab, key: string | null = KEY) =>
  tab.window.dispatchEvent(Object.assign(new Event("storage"), { key }));
const saved = () => JSON.parse(storage.get(KEY)!);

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

it("does not write over what another tab saved before this one heard of it", async () => {
  const [a, b] = [await openTab(), await openTab()];
  a.updateProfile((p) => ({ ...p, nickname: "Ana" }));
  b.updateProfile((p) => ({ ...p, seen: { titles: [], level: 2 } }));
  expect(saved()).toMatchObject({ nickname: "Ana", seen: { level: 2 } });
});

it("redraws once for each change of another tab, and writes nothing for a change that does nothing", async () => {
  const [a, b] = [await openTab(), await openTab()];
  const drawn = vi.fn();
  a.subscribeProfile(drawn);
  b.updateProfile((p) => ({ ...p, nickname: "Bia" }));
  tell(a);
  tell(a);
  a.updateProfile((p) => p);
  expect(a.readProfile().nickname).toBe("Bia");
  expect(drawn).toHaveBeenCalledTimes(1);
});

it("catches up when restored by the Back button", async () => {
  const [a, b] = [await openTab(), await openTab()];
  b.updateProfile((p) => ({ ...p, nickname: "Bia" }));
  a.window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  expect(a.readProfile().nickname).toBe("Bia");
});

it("does not bring back a profile the player cleared", async () => {
  const tab = await openTab();
  tab.updateProfile((p) => ({ ...p, nickname: "Ana" }));
  storage.clear();
  tell(tab, null);
  expect(tab.readProfile().nickname).toBeNull();
});

it("keeps the choice for this visit with the storage full", async () => {
  const tab = await openTab();
  full = true;
  tab.updateProfile((p) => ({ ...p, nickname: "Ana" }));
  tab.updateProfile((p) => ({ ...p, gender: "f" }));
  expect(tab.readProfile()).toMatchObject({ nickname: "Ana", gender: "f" });
});
