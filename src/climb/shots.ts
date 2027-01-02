import { PEAKS } from "@/engine/peaks";
import { clamp, lerp, type Vec3 } from "./matrix";
import { EVEREST, FLAGS, LANDING_SIDE, MOUNTAINS, PASS_TURN, placeAt, signPlace, towardsPeak } from "./route";

/** Where the camera stands: to see the balloon arrive at a peak, with the balloon and the flag both in view, and at the end. */

export type Shot = { camera: Vec3; target: Vec3 };
/** Half of what the free part of the screen shows across and up, one unit away from the camera. */
export type Reach = { x: number; y: number };

/** Part of the reach to fill: the rest is for the signs and the edges. */
const FILL = 0.92;
/** Half the height to show, for the balloon and the sign over the flag. */
const TALL = 9;
/** Half the width, on Everest and around the line from the balloon to the flag of the other peaks. */
const LANDING_WIDE = 7;
const PASS_MARGIN = 4.2;
/** How far from what it looks at the camera may be. */
const DISTANCE = [24, 60] as const;

const distanceTo = (wide: number, { x, y }: Reach, nearer = 0) => clamp(Math.max(wide / (x * FILL) + nearer, TALL / (y * FILL)), ...DISTANCE);

/** From the outside of the way up, behind the balloon: the flag is the closest, and Everest stands at the back. */
function passShot(i: number, reach: Reach): Shot {
  const [x, z, top] = MOUNTAINS[i];
  const beside = towardsPeak(placeAt(PEAKS[i].height), i, 1);
  const gap = Math.hypot(x - beside[0], z - beside[2]);
  const side = [(x - beside[0]) / gap, (z - beside[2]) / gap];
  const back = [side[1], -side[0]];
  const [turnBack, turnAside] = [Math.cos(PASS_TURN), Math.sin(PASS_TURN)];
  const away = distanceTo((gap * turnBack) / 2 + PASS_MARGIN, reach, (gap * turnAside) / 2);
  const target: Vec3 = [lerp(beside[0], x, 0.5), top + 3.8, lerp(beside[2], z, 0.5)];
  return {
    camera: [target[0] + (back[0] * turnBack + side[0] * turnAside) * away, top + 4.5, target[2] + (back[1] * turnBack + side[1] * turnAside) * away],
    target,
  };
}

/** Level with the summit, turning along with the balloon that comes in from the side. */
function landingShot(at: Vec3, reach: Reach): Shot {
  const [, , top] = MOUNTAINS[EVEREST];
  const [x, z] = FLAGS[EVEREST].foot.map((v) => v * 0.35);
  const away = distanceTo(LANDING_WIDE, reach);
  return {
    camera: [x + Math.cos(LANDING_SIDE) * away, top + 3, z + Math.sin(LANDING_SIDE) * away],
    target: [x + at[0] * 0.6, top + 3.5, z + at[2] * 0.6],
  };
}

/** The shot of a peak, by its place in `PEAKS`, for a balloon at a place. */
export const arrivalShot = (i: number, at: Vec3, reach: Reach): Shot => (i === EVEREST ? landingShot(at, reach) : passShot(i, reach));

/** How high the camera looks at the end, to have the whole mountain in view. */
const END_MIDDLE = 46;
const END_HEIGHT = 58;

/**
 * The end of the climb, `away` from Everest. Where the free part is so low that
 * the summit would be left out, the camera looks higher up. `sign` is the height
 * of a sign, one unit away from the camera.
 */
export function endShot(angle: number, away: number, reach: Reach, sign: number): Shot {
  const middle = signPlace(EVEREST)[1] + away * (sign - reach.y);
  return { camera: [Math.cos(angle) * away, END_HEIGHT, Math.sin(angle) * away], target: [0, Math.max(END_MIDDLE, middle), 0] };
}
