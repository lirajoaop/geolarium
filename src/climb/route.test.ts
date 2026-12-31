import { describe, expect, it } from "vitest";
import { PEAKS } from "@/engine/peaks";
import { SUMMIT_M } from "@/engine/prompts";
import { MOUNTAINS, mountainUniform, placeAt } from "./route";

const fromCentre = ([x, , z]: readonly number[]) => Math.hypot(x, z);

describe("route", () => {
  it("climbs and closes in on the summit", () => {
    let last = placeAt(0);
    for (let m = 100; m <= SUMMIT_M; m += 100) {
      const here = placeAt(m);
      expect(here[1]).toBeGreaterThan(last[1]);
      expect(fromCentre(here)).toBeLessThan(fromCentre(last));
      last = here;
    }
  });

  it("goes past every peak near its top, without crossing it", () => {
    PEAKS.forEach(({ height }, i) => {
      const [x, , z] = placeAt(height);
      const distance = Math.hypot(x - MOUNTAINS[i][0], z - MOUNTAINS[i][1]);
      expect(distance).toBeGreaterThan(8);
      expect(distance).toBeLessThan(25);
    });
  });

  it("gives the shaders Everest first", () => {
    const uniform = mountainUniform();
    expect(uniform).toHaveLength(24);
    expect([...uniform.slice(0, 2)]).toEqual([0, 0]);
    expect(uniform[2]).toBeCloseTo(SUMMIT_M / 100, 3);
  });
});
