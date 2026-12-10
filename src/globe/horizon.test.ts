import { geoOrthographic } from "d3-geo";
import { describe, expect, it } from "vitest";
import { frame, GROUND, lean, RIM_GAP, unlean } from "./horizon";
import { fromRotation, type Rotation } from "./versor";

const close = (a: number[], b: number[], digits = 6) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits));

function project(width: number, height: number, zoom: number, tilt: number, rotation: Rotation, point: [number, number]) {
  const f = frame(width, height, zoom, tilt);
  return geoOrthographic().scale(f.radius).translate(f.centre).rotate(lean(rotation, f.lean))(point)!;
}

describe("horizon camera", () => {
  it("is the plain centred globe at tilt 0", () => {
    const f = frame(400, 300, 2, 0);
    expect(f.radius).toBe((150 - RIM_GAP) * 2);
    close(f.centre, [200, 150]);
    expect(f.lean).toBe(0);
  });

  it("stands the point in focus on the ground at full tilt", () => {
    for (const rotation of [
      [-30, 20, 0],
      [120, -50, 35],
    ] as Rotation[]) {
      const focus: [number, number] = [-rotation[0], -rotation[1]];
      for (const zoom of [1, 3]) close(project(400, 400, zoom, 1, rotation, focus), [200, 400 * GROUND], 4);
    }
  });

  it("raises the horizon above the ground with sky left over", () => {
    const f = frame(400, 400, 1, 1);
    const top = f.centre[1] - f.radius;
    expect(top).toBeLessThan(400 * GROUND);
    expect(top).toBeGreaterThan(0);
  });

  it("eases between the two views", () => {
    const half = frame(400, 400, 1, 0.5);
    expect(half.ground[1]).toBeCloseTo(200 + (400 * GROUND - 200) / 2);
    expect(half.lean).toBeGreaterThan(0);
    expect(half.lean).toBeLessThan(frame(400, 400, 1, 1).lean);
  });

  it("undoes a lean", () => {
    const r: Rotation = [40, -20, 10];
    close(unlean(fromRotation(lean(r, 25)), 25), r);
  });
});
