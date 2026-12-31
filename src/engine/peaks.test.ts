import { describe, expect, it } from "vitest";
import { highestPeak, PEAKS } from "./peaks";
import { SUMMIT_M } from "./prompts";

describe("peaks", () => {
  it("go up to the summit", () => {
    const heights = PEAKS.map((p) => p.height);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
    expect(heights.at(-1)).toBe(SUMMIT_M);
  });

  it("names the highest one passed", () => {
    expect(highestPeak(0)).toBeNull();
    expect(highestPeak(2994)).toBeNull();
    expect(highestPeak(2995)?.id).toBe("neblina");
    expect(highestPeak(6000)?.id).toBe("kilimanjaro");
    expect(highestPeak(SUMMIT_M)?.id).toBe("everest");
  });
});
