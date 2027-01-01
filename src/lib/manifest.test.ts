import { describe, expect, it } from "vitest";
import { ROUTES } from "@/content";
import { appManifest } from "./manifest";

describe("appManifest", () => {
  it("keeps an installed game in the language it was installed in", () => {
    const [pt, en] = [appManifest("pt"), appManifest("en")];
    expect(pt.id).not.toBe(en.id);
    expect([pt.start_url, en.start_url]).toEqual([ROUTES.pt.lobby, ROUTES.en.lobby]);
    expect(en.shortcuts!.map(({ url }) => url)).toEqual([ROUTES.en.path, ROUTES.en.hotcold, ROUTES.en.flag]);
  });

  it("has the icons Chrome asks for, and one Android can cut", () => {
    const { icons } = appManifest("pt");
    expect(icons!.filter(({ purpose }) => purpose === "any").map(({ sizes }) => sizes)).toEqual(["192x192", "512x512"]);
    expect(icons!.some(({ purpose }) => purpose === "maskable")).toBe(true);
  });
});
