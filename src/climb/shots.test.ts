import { describe, expect, it } from "vitest";
import { PEAKS } from "@/engine/peaks";
import { SUMMIT_M } from "@/engine/prompts";
import { lookAt, multiply, perspective, project, type Vec3 } from "./matrix";
import { EVEREST, FLAGS, landing, MOUNTAINS, PENNANT_LENGTH, placeAt, signPlace, towardsPeak } from "./route";
import { arrivalShot, endShot, type Reach } from "./shots";

/** What is free of the screen in a flight: half its width and height, in CSS pixels, and the part of the view that takes. */
const SCREENS: Record<string, { half: [number, number]; reach: Reach }> = {
  "320x568": { half: [148, 210], reach: { x: 0.278, y: 0.395 } },
  "390x844": { half: [183, 340], reach: { x: 0.231, y: 0.43 } },
  "740x360": { half: [160, 145], reach: { x: 0.408, y: 0.37 } },
  "1280x720": { half: [608, 260], reach: { x: 0.774, y: 0.331 } },
};
/** From the middle of the balloon, in units of the scene. */
const BALLOON = { radius: 2.7, top: 2.7, basket: -5.2 };
/** Half of the widest sign, in CSS pixels. */
const SIGN = 62;

const arriving = (i: number): Vec3 => (i === EVEREST ? landing(placeAt(SUMMIT_M), 1) : towardsPeak(placeAt(PEAKS[i].height), i, 1));

describe.each(Object.entries(SCREENS))("the shot of a peak at %s", (_, { half, reach }) => {
  it.each(PEAKS.map(({ id }, i) => [id, i] as const))("holds the whole balloon and the flag of %s, apart", (_, i) => {
    const at = arriving(i);
    const { camera, target } = arrivalShot(i, at, reach);
    // Square, with a reach of 1.
    const view = multiply(perspective(Math.PI / 2, 1, 0.5, 500, [0, 0]), lookAt(camera, target));
    const on = (p: Vec3) => {
      const { x, y } = project(view, p);
      return { x: (x / reach.x) * half[0], y: (y / reach.y) * half[1] };
    };
    const middle = on(at);
    const radius = Math.abs(on([at[0], at[1] + BALLOON.top, at[2]]).y - middle.y);
    const { foot, flies } = FLAGS[i];
    const pole = on([foot[0], MOUNTAINS[i][2] + 3, foot[1]]);
    const tip = on([foot[0] + flies[0] * PENNANT_LENGTH, MOUNTAINS[i][2] + 3, foot[1] + flies[1] * PENNANT_LENGTH]);

    expect(Math.abs(middle.x) + radius).toBeLessThan(half[0]);
    expect(middle.y + radius).toBeLessThan(half[1]);
    expect(on([at[0], at[1] + BALLOON.basket, at[2]]).y).toBeGreaterThan(-half[1]);
    expect(Math.abs(tip.x)).toBeLessThan(half[0]);
    expect(Math.abs(pole.x) + SIGN).toBeLessThan(half[0] + 12);
    // The flag flies away from the balloon, wide enough to be seen.
    expect(Math.abs(pole.x - middle.x)).toBeGreaterThan(radius);
    expect(Math.abs(tip.x - middle.x)).toBeGreaterThan(Math.abs(pole.x - middle.x) + 20);
  });
});

/** The same at the end, whose card leaves less room: the height of the screen and of its free part, and the camera. */
const ENDS = {
  "320x568": { height: 568, free: 112, fov: 0.98, away: 330 },
  "390x844": { height: 844, free: 160, fov: 0.98, away: 330 },
  "740x360": { height: 360, free: 208, fov: 0.86, away: 205 },
  "1280x720": { height: 720, free: 160, fov: 0.86, away: 205 },
};
/** Height of a sign, in CSS pixels. */
const SIGN_HEIGHT = 44;

describe.each(Object.entries(ENDS))("the end at %s", (_, { height, free, fov, away }) => {
  const reach = { x: 1, y: (Math.tan(fov / 2) * free) / height };

  it.each([0, 1, 2, 3, 4, 5, 6])("has the summit and its sign in the free part, from the side %s", (angle) => {
    const { camera, target } = endShot(angle, away, reach, (2 * Math.tan(fov / 2) * SIGN_HEIGHT) / height);
    const view = multiply(perspective(Math.PI / 2, 1, 0.5, 500, [0, 0]), lookAt(camera, target));
    const y = (p: Vec3) => (project(view, p).y / reach.y) * (free / 2);
    expect(y(signPlace(EVEREST)) + SIGN_HEIGHT).toBeLessThan(free / 2 + 4);
    expect(y([0, MOUNTAINS[EVEREST][2], 0])).toBeGreaterThan(-free / 2);
  });
});

it("the end looks at the middle of the mountain where there is room for all of it", () => {
  expect(endShot(0, 330, { x: 0.3, y: 0.4 }, 0.1).target).toEqual([0, 46, 0]);
});
