import { describe, expect, it } from "vitest";
import { createPace } from "./pace";

/** Runs frames whose length depends on the scale and returns the scales asked for, or "give-up". */
function run(msAt: (scale: number) => number, frames = 3000) {
  let scale = 1.4;
  const pace = createPace(scale);
  const asked: (number | "give-up")[] = [];
  for (let i = 0; i < frames; i++) {
    const change = pace.frame(msAt(scale));
    if (change === "give-up") return [...asked, change];
    if (change) asked.push((scale = change.scale));
  }
  return asked;
}

describe("pace", () => {
  it("leaves a smooth scene alone", () => {
    expect(run(() => 16.7)).toEqual([]);
  });

  it("lowers the resolution until the frames fit", () => {
    const asked = run((scale) => Math.max(16.7, 22 * (scale / 1.4) ** 2));
    expect(asked).toHaveLength(1);
    expect(asked[0]).toBeCloseTo(1.19);
  });

  it("goes back to the best scale when lowering does not help", () => {
    const asked = run(() => 33);
    expect(asked.at(-1)).toBe(1.4);
    expect(asked).toHaveLength(4);
  });

  it("gives up on a scene drawn in software, within seconds", () => {
    const frames = 40;
    expect(run(() => 400, frames)).toEqual(["give-up"]);
  });

  it("ignores the time a page spends in the background", () => {
    const pace = createPace(1);
    for (let i = 0; i < 500; i++) expect(pace.frame(i % 50 ? 16.7 : 60_000)).toBeNull();
  });

  it("gives up at once on frames that take forever", () => {
    const pace = createPace(1);
    expect([900, 900, 900, 900].map((ms) => pace.frame(ms))).toEqual([null, null, null, "give-up"]);
    // Longer than a pause too, when they come in a row.
    const slower = createPace(1);
    expect([3000, 3000, 3000, 3000].map((ms) => slower.frame(ms)).at(-1)).toBe("give-up");
  });
});
