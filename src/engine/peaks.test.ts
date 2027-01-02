import { describe, expect, it } from "vitest";
import countriesJson from "@/data/countries.json";
import { highestPeak, PEAKS, type PeakId } from "./peaks";
import { SUMMIT_M } from "./prompts";

describe("peaks", () => {
  it("go up to the summit", () => {
    const heights = PEAKS.map((p) => p.height);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
    expect(heights.at(-1)).toBe(SUMMIT_M);
  });

  it("have the height the questions give to the highest point of their countries", () => {
    const highest: Record<PeakId, string[]> = {
      neblina: ["BRA"],
      fuji: ["JPN"],
      montBlanc: ["FRA"],
      kilimanjaro: ["TZA"],
      aconcagua: ["ARG"],
      everest: ["NPL", "CHN"],
    };
    for (const { id, height } of PEAKS) {
      for (const country of highest[id]) expect(countriesJson.find((c) => c.id === country)?.highestM, country).toBe(height);
    }
  });

  it("names the highest one passed", () => {
    expect(highestPeak(0)).toBeNull();
    expect(highestPeak(2994)).toBeNull();
    expect(highestPeak(2995)?.id).toBe("neblina");
    expect(highestPeak(6000)?.id).toBe("kilimanjaro");
    expect(highestPeak(SUMMIT_M)?.id).toBe("everest");
  });
});
