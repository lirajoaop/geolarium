import { describe, expect, it } from "vitest";
import { PEAKS } from "@/engine/peaks";
import { SUMMIT_M } from "@/engine/prompts";
import { FLAGS, landing, MOUNTAINS, mountainUniform, placeAt, towardsPeak } from "./route";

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

  it("comes closer to a peak as it passes, at the same height and without touching it", () => {
    PEAKS.slice(0, -1).forEach(({ height }, i) => {
      const [x, z] = MOUNTAINS[i];
      const at = placeAt(height);
      const distance = (part: number) => {
        const place = towardsPeak(at, i, part);
        expect(place[1]).toBe(at[1]);
        return Math.hypot(place[0] - x, place[2] - z);
      };
      expect(distance(0)).toBeCloseTo(Math.hypot(at[0] - x, at[2] - z));
      expect(distance(0.5)).toBeLessThan(distance(0));
      expect(distance(1)).toBeLessThan(distance(0.5));
      expect(distance(1)).toBeGreaterThan(8);
    });
  });

  it("lands on the summit from above, clear of the flag", () => {
    const end = placeAt(SUMMIT_M);
    expect(landing(end, 0)).toEqual(end);
    const [x, y, z] = landing(end, 1);
    expect([x, z]).toEqual([0, 0]);
    expect(landing(end, 0.7)[1]).toBeGreaterThan(y + 2);
    expect(Math.hypot(...FLAGS[FLAGS.length - 1].foot)).toBeGreaterThan(3);
  });

  it("gives the shaders Everest first", () => {
    const uniform = mountainUniform();
    expect(uniform).toHaveLength(24);
    expect([...uniform.slice(0, 2)]).toEqual([0, 0]);
    expect(uniform[2]).toBeCloseTo(SUMMIT_M / 100, 3);
  });
});
