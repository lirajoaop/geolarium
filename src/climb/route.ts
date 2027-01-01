import { PEAKS } from "@/engine/peaks";
import { SUMMIT_M } from "@/engine/prompts";
import { lerp, type Vec3 } from "./matrix";

/**
 * The way up: a spiral around Everest that closes in as it climbs, with each
 * of the other peaks standing beside it at its own height. One unit of the
 * scene is 100 m of height.
 */
const METRES = 100;
/** How far the balloon flies above the height it stands for, clear of the ground. */
const CLEARANCE = 5.4;
const START_RADIUS = 124;
const END_RADIUS = 11;
/** Radians around the mountain from the sea to the summit. */
const TURN = 3.4;
/** How far outside the route the peaks stand, and how much further along it. */
const PEAK_ASIDE = 19;
const PEAK_AHEAD = 0.05;
/** Its place in `PEAKS`. */
export const EVEREST = PEAKS.length - 1;
const EVEREST_WIDTH = 106;
const PEAK_WIDTH = 0.66;

export const angleAt = (climbed: number) => climbed * TURN;
const radiusAt = (climbed: number) => START_RADIUS * (1 - climbed) + END_RADIUS * climbed;

/** Where the balloon is at a height, in metres. */
export function placeAt(metres: number): Vec3 {
  const climbed = metres / SUMMIT_M;
  const angle = angleAt(climbed);
  const radius = radiusAt(climbed);
  return [Math.cos(angle) * radius, metres / METRES + CLEARANCE, Math.sin(angle) * radius];
}

/** x, z, height and width of each mountain, in the order of `PEAKS`; Everest stands in the middle. */
export const MOUNTAINS: readonly (readonly [number, number, number, number])[] = PEAKS.map(({ height }, i) => {
  const top = height / METRES;
  if (i === EVEREST) return [0, 0, top, EVEREST_WIDTH] as const;
  const climbed = height / SUMMIT_M;
  const angle = angleAt(climbed) + PEAK_AHEAD;
  const radius = radiusAt(climbed) + PEAK_ASIDE;
  return [Math.cos(angle) * radius, Math.sin(angle) * radius, top, top * PEAK_WIDTH] as const;
});

/** How close the balloon comes to a peak as it passes, from its middle to the flag. */
const PASS_GAP = 11;
/** From the middle of the balloon to under its basket, which sinks a little in the snow. */
const STANDING = 4.5;
/** How much the camera turns to the outside of the way up to see a pass, in radians: 0 is from behind, square to the line from the balloon to the flag. */
export const PASS_TURN = 0.9;
/** The side of the summit, in radians around it, seen in the landing: the sun shines on it, and the balloon comes in from the left. */
export const LANDING_SIDE = 2.75;
/** The flag of Everest stands beside the summit, clear of the balloon that lands there. */
const EVEREST_FLAG_ASIDE = 4;

export const PENNANT_LENGTH = 3.2;
/** Of a peak: the foot of its flag and the way the flag flies, across the view of who arrives. */
export type FlagSpot = { foot: readonly [number, number]; flies: readonly [number, number] };
export const FLAGS: readonly FlagSpot[] = MOUNTAINS.map(([x, z], i) => {
  if (i === EVEREST) {
    const flies = [Math.sin(LANDING_SIDE), -Math.cos(LANDING_SIDE)] as const;
    return { foot: [flies[0] * EVEREST_FLAG_ASIDE, flies[1] * EVEREST_FLAG_ASIDE], flies };
  }
  // Outwards, turned along with the camera.
  const angle = Math.atan2(z, x) + PASS_TURN;
  return { foot: [x, z], flies: [Math.cos(angle), Math.sin(angle)] };
});

/** Where the sign of a peak stands: over its flag, which on Everest leaves the balloon in view. */
export const signPlace = (i: number): Vec3 => {
  const { foot, flies } = FLAGS[i];
  const along = i === EVEREST ? PENNANT_LENGTH / 2 : 0;
  return [foot[0] + flies[0] * along, MOUNTAINS[i][2] + 4.4, foot[1] + flies[1] * along];
};

/** A place of the balloon taken towards a peak, by a part of the way from 0 to 1. */
export function towardsPeak(at: Vec3, i: number, part: number): Vec3 {
  const [x, z] = MOUNTAINS[i];
  const distance = Math.hypot(x - at[0], z - at[2]);
  const k = part * Math.max(0, 1 - PASS_GAP / distance);
  return [lerp(at[0], x, k), at[1], lerp(at[2], z, k)];
}

/** Takes the balloon from the end of the way up to the summit, from above. */
export function landing(at: Vec3, part: number): Vec3 {
  const [x, z, top] = MOUNTAINS[EVEREST];
  return [lerp(at[0], x, part), lerp(at[1], top + STANDING, part) + Math.sin(part * Math.PI) * 3.5, lerp(at[2], z, part)];
}

/** The mountains as the ground shader takes them: Everest, the last peak, comes first there. */
export const mountainUniform = () => new Float32Array([MOUNTAINS[MOUNTAINS.length - 1], ...MOUNTAINS.slice(0, -1)].flat());
