import { PEAKS } from "@/engine/peaks";
import { SUMMIT_M } from "@/engine/prompts";
import type { Vec3 } from "./matrix";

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
export const MOUNTAINS: readonly (readonly [number, number, number, number])[] = PEAKS.map(({ id, height }) => {
  const top = height / METRES;
  if (id === "everest") return [0, 0, top, EVEREST_WIDTH] as const;
  const climbed = height / SUMMIT_M;
  const angle = angleAt(climbed) + PEAK_AHEAD;
  const radius = radiusAt(climbed) + PEAK_ASIDE;
  return [Math.cos(angle) * radius, Math.sin(angle) * radius, top, top * PEAK_WIDTH] as const;
});

/** The mountains as the ground shader takes them: Everest, the last peak, comes first there. */
export const mountainUniform = () => new Float32Array([MOUNTAINS[MOUNTAINS.length - 1], ...MOUNTAINS.slice(0, -1)].flat());
