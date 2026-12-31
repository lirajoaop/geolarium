import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { claimDestination, forgetDestination, reachDestination, rememberDestination, rememberedDestination } from "./after-sign-in";

const KEY = "geolarium:after-sign-in";
let storage: Map<string, string>;

beforeEach(() => {
  storage = new Map();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

it("keeps one destination, the latest", () => {
  expect(rememberedDestination()).toBe(null);
  rememberDestination({ invite: "ABCD2345" });
  expect(rememberedDestination()).toEqual({ invite: "ABCD2345" });
  rememberDestination({ mode: "flag" });
  expect(rememberedDestination()).toEqual({ mode: "flag" });
  forgetDestination();
  expect(rememberedDestination()).toBe(null);
});

it.each(["ABCD2345", "{", "null", "1", "{}", '{"mode":"atlas"}', '{"invite":""}', '{"invite":7}'])(
  "ignores %s in storage",
  (value) => {
    storage.set(KEY, value);
    expect(rememberedDestination()).toBe(null);
  },
);

it("forgets a challenge only when the player is on it", () => {
  rememberDestination({ mode: "hotcold" });
  reachDestination("flag");
  reachDestination("invite");
  expect(rememberedDestination()).toEqual({ mode: "hotcold" });
  reachDestination("hotcold");
  expect(rememberedDestination()).toBe(null);
});

it("takes the player back to the climb", () => {
  rememberDestination({ mode: "path" });
  expect(rememberedDestination()).toEqual({ mode: "path" });
  reachDestination("path");
  expect(rememberedDestination()).toBe(null);
});

it("forgets an invite when the player opens one", () => {
  rememberDestination({ invite: "ABCD2345" });
  reachDestination("hotcold");
  expect(rememberedDestination()).toEqual({ invite: "ABCD2345" });
  reachDestination("invite");
  expect(rememberedDestination()).toBe(null);
});

it("drops what another account has seen", () => {
  rememberDestination({ mode: "flag" });
  claimDestination("ana");
  claimDestination("ana");
  expect(rememberedDestination()).toEqual({ mode: "flag" });
  claimDestination("bia");
  expect(rememberedDestination()).toBe(null);
});

it("gives what was remembered anew to whoever signs in next", () => {
  rememberDestination({ mode: "flag" });
  claimDestination("ana");
  rememberDestination({ mode: "flag" });
  claimDestination("bia");
  expect(rememberedDestination()).toEqual({ mode: "flag" });
});

it("does without storage when it is blocked", () => {
  const blocked = () => {
    throw new DOMException("blocked", "SecurityError");
  };
  vi.stubGlobal("sessionStorage", { getItem: blocked, setItem: blocked, removeItem: blocked });
  expect(() => {
    rememberDestination({ mode: "flag" });
    claimDestination("ana");
    reachDestination("flag");
    forgetDestination();
  }).not.toThrow();
  expect(rememberedDestination()).toBe(null);
});
