import { describe, expect, it } from "vitest";
import countriesJson from "@/data/countries.json";
import rarityJson from "@/data/rarity.json";
import { answerPath, claimPathSave, flyPath, newPathSave, parsePathSave, restorePathRound, type PathSave } from "./path-save";
import { altitude, buildPrompts, drawPrompts, SUMMIT_M, type Prompt, type Rarity } from "./prompts";
import { createRng } from "./random";
import type { Country } from "./types";

const countries = countriesJson as Country[];
const all = buildPrompts(countries, rarityJson as Rarity);
const byId = new Map(all.map((p) => [p.id, p]));
const ids = new Set(countries.map((c) => c.id));
const drawn = drawPrompts(all, [], createRng(1));
const fresh = () => newPathSave(drawn, []);
/** The rarest answer to each question, one after the other. */
function play(save: PathSave, prompts: readonly Prompt[], n: number) {
  for (const prompt of prompts.slice(0, n)) {
    save = flyPath(answerPath(save, prompt.answers.findLast((a) => !save.answers.includes(a.id))!.id));
  }
  return save;
}

describe("path save", () => {
  it("comes back the same after being stored", () => {
    const save = { ...answerPath(play(fresh(), drawn, 2), "BRA"), owner: "ana" };
    expect(parsePathSave(JSON.parse(JSON.stringify(save)))).toEqual(save);
  });

  it("refuses what is malformed", () => {
    const save = answerPath(fresh(), "BRA");
    for (const bad of [
      null,
      "x",
      {},
      { ...save, prompts: save.prompts.slice(1) },
      { ...save, answers: ["BRA", "BRA"] },
      { ...save, answers: ["BRA", "ARG"] },
      { ...save, flown: 2 },
      { ...save, flown: -1 },
      { ...save, flown: 0.5 },
      { ...save, recent: [1] },
      { ...save, owner: 3 },
    ]) {
      expect(parsePathSave(bad)).toBeNull();
    }
  });

  it("takes an answer only once the balloon has flown for the last one", () => {
    const first = answerPath(fresh(), "BRA");
    expect(answerPath(first, "ARG")).toBe(first);
    const flown = flyPath(first);
    expect(answerPath(flown, "BRA")).toBe(flown);
    expect(answerPath(flown, "ARG").answers).toEqual(["BRA", "ARG"]);
    expect(flyPath(flown)).toBe(flown);
  });

  it("takes no more answers than questions", () => {
    const over = play(fresh(), drawn, 5);
    expect(answerPath(over, [...ids].find((id) => !over.answers.includes(id))!)).toBe(over);
  });

  it("grades a restored round with the rarity of now", () => {
    const save = play(fresh(), drawn, 1);
    const before = altitude(restorePathRound(save, byId, ids)!.answers);
    const cheaper = new Map(all.map((p) => [p.id, { ...p, answers: p.answers.map((a) => ({ ...a, band: 1 as const })) }]));
    const after = altitude(restorePathRound(save, cheaper, ids)!.answers);
    expect(before).toBe(1770);
    expect(after).toBe(354);
  });

  it("goes on with a question no longer drawn", () => {
    const asked = [...all.filter((p) => p.undrawn).slice(0, 1), ...drawn.slice(1)];
    expect(asked[0].undrawn).toBe(true);
    const save = play(newPathSave(asked, []), asked, 5);
    for (const answers of [[], save.answers]) {
      const round = restorePathRound({ ...save, answers }, byId, ids)!;
      expect(round.prompts).toEqual(asked);
      expect(altitude(round.answers)).toBe(answers.length ? SUMMIT_M : 0);
    }
  });

  it("drops a round whose question or country is gone", () => {
    const save = answerPath(fresh(), "BRA");
    expect(restorePathRound({ ...save, prompts: ["gone", ...save.prompts.slice(1)] }, byId, ids)).toBeNull();
    expect(restorePathRound({ ...save, answers: ["XXX"] }, byId, ids)).toBeNull();
  });

  it("stays with its account", () => {
    const save = fresh();
    expect(claimPathSave(save, undefined)).toBe(save);
    const mine = claimPathSave(save, "ana")!;
    expect(mine.owner).toBe("ana");
    expect(claimPathSave(mine, "ana")).toBe(mine);
    // Signed out, the same player goes on.
    expect(claimPathSave(mine, undefined)).toBe(mine);
    expect(claimPathSave(mine, "bia")).toBeNull();
    expect(claimPathSave(null, "ana")).toBeNull();
  });

  it("keeps the questions just drawn as recent", () => {
    expect(newPathSave(drawn, ["older"]).recent).toEqual(["older", ...drawn.map((p) => p.id)]);
  });
});
