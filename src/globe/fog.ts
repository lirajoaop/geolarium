import { geoRotation } from "d3-geo";
import { createRng } from "../engine/random";
import { cartesian, type Vec3 } from "./versor";

/**
 * The atlas fog as a ground mist: fractal value noise sampled at each point
 * of the sphere, so the texture turns with the globe, drifting slowly on its
 * own. Pure arithmetic; the globe clips it to the countries still veiled.
 */

/** Lattice cells per unit of the sphere's radius in the coarsest octave: blotches about 11° wide. */
const FREQUENCY = 5;
/** Each octave's drift in radians per second along x, y and z, in its own direction. Finer octaves would be smaller than a pixel of the fog layer. */
const DRIFT = [0.011, 0.004, 0.006, -0.008, 0.009, 0.003, 0.006, -0.007, 0.01];
const OCTAVES = DRIFT.length / 3;
/** The octaves' weights (½, ¼, ⅛…) add up to this. */
const WEIGHTS = 1 - 0.5 ** OCTAVES;
/** Density below LOW is clear, above HIGH as thick as the mist gets. */
const LOW = 0.3;
const HIGH = 0.78;
/** The thickest mist still lets the ground and borders show through. */
const MAX_ALPHA = 0.85;
/** The fog layer is sized so the globe's radius spans about this many of its pixels: the cost stays the same at any size. */
export const FOG_RADIUS = 72;

const SIZE = 256;
const MASK = SIZE - 1;
/** A shuffled 0–255 permutation, doubled so a lookup never needs wrapping, and a random value per lattice hash. */
const PERM = new Uint8Array(SIZE * 2);
const VALUES = new Float32Array(SIZE);
{
  const random = createRng(0x6f67);
  const order = Array.from({ length: SIZE }, (_, i) => i);
  for (let i = MASK; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (let i = 0; i < SIZE * 2; i++) PERM[i] = order[i & MASK];
  for (let i = 0; i < SIZE; i++) VALUES[i] = random();
}

const value = (i: number, j: number, k: number) => VALUES[PERM[PERM[PERM[i] + j] + k]];
const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Smooth value noise in 3D, from 0 to 1, repeating every 256 units. */
export function valueNoise(x: number, y: number, z: number): number {
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  const fz = Math.floor(z);
  const i = fx & MASK;
  const j = fy & MASK;
  const k = fz & MASK;
  const i1 = (i + 1) & MASK;
  const j1 = (j + 1) & MASK;
  const k1 = (k + 1) & MASK;
  const u = smooth(x - fx);
  const v = smooth(y - fy);
  const w = smooth(z - fz);
  return lerp(
    lerp(lerp(value(i, j, k), value(i1, j, k), u), lerp(value(i, j1, k), value(i1, j1, k), u), v),
    lerp(lerp(value(i, j, k1), value(i1, j, k1), u), lerp(value(i, j1, k1), value(i1, j1, k1), u), v),
    w,
  );
}

function density(x: number, y: number, z: number, seconds: number): number {
  let sum = 0;
  let weight = 0.5;
  let frequency = FREQUENCY;
  for (let o = 0; o < DRIFT.length; o += 3) {
    sum +=
      weight *
      valueNoise(
        (x + DRIFT[o] * seconds) * frequency,
        (y + DRIFT[o + 1] * seconds) * frequency,
        (z + DRIFT[o + 2] * seconds) * frequency,
      );
    frequency *= 2;
    weight *= 0.5;
  }
  return sum / WEIGHTS;
}

/** How thick the mist is, 0 to 1, over a point of the unit sphere after the given seconds. */
export function fogDensity([x, y, z]: Vec3, seconds: number): number {
  return density(x, y, z, seconds);
}

/** Opacity of the mist for a density: clear in the thin patches, never fully opaque. */
export function fogAlpha(density: number): number {
  const t = Math.min(1, Math.max(0, (density - LOW) / (HIGH - LOW)));
  return smooth(t) * MAX_ALPHA;
}

/** The orthographic view in the fog layer's own pixels. */
export type FogView = {
  width: number;
  height: number;
  /** Centre of the globe and its radius. */
  cx: number;
  cy: number;
  scale: number;
  /** Where the globe's rotation sends the x, y and z axes (see rotationAxes). */
  axes: readonly [Vec3, Vec3, Vec3];
};

/**
 * The point of the unit sphere seen at a pixel, back in the globe's own
 * frame, or null off the globe: the orthographic projection in reverse.
 */
export function spherePoint(px: number, py: number, { cx, cy, scale, axes: [ax, ay, az] }: FogView): Vec3 | null {
  const u = (px - cx) / scale;
  const w = (cy - py) / scale;
  const r = u * u + w * w;
  if (r > 1) return null;
  const f = Math.sqrt(1 - r);
  // The rotated point is (f, u, w); the axes are orthonormal, so undoing the turn is a dot product with each.
  return [ax[0] * f + ax[1] * u + ax[2] * w, ay[0] * f + ay[1] * u + ay[2] * w, az[0] * f + az[1] * u + az[2] * w];
}

/**
 * Paints the mist into RGBA pixels of the given view, one sample per pixel
 * centre: the colour everywhere on the globe, the opacity from the density,
 * off the globe transparent.
 */
export function paintFog(
  pixels: Uint8ClampedArray,
  view: FogView,
  [r, g, b]: readonly [number, number, number],
  seconds: number,
): void {
  // spherePoint and fogDensity written out: this runs for every pixel, many times a second.
  const { width, height, cx, cy, scale } = view;
  const [ax, ay, az] = view.axes;
  let i = 0;
  for (let y = 0; y < height; y++) {
    const w = (cy - y - 0.5) / scale;
    for (let x = 0; x < width; x++, i += 4) {
      const u = (x + 0.5 - cx) / scale;
      const rr = u * u + w * w;
      pixels[i] = r;
      pixels[i + 1] = g;
      pixels[i + 2] = b;
      if (rr > 1) {
        pixels[i + 3] = 0;
        continue;
      }
      const f = Math.sqrt(1 - rr);
      const d = density(
        ax[0] * f + ax[1] * u + ax[2] * w,
        ay[0] * f + ay[1] * u + ay[2] * w,
        az[0] * f + az[1] * u + az[2] * w,
        seconds,
      );
      pixels[i + 3] = Math.round(255 * fogAlpha(d));
    }
  }
}

/**
 * Where a globe rotation sends the x, y and z axes. A point's unit vector v
 * turns to v' = x·X + y·Y + z·Z; on the orthographic globe it then sits at
 * (v'y, −v'z) from the centre, times the scale, facing the viewer while v'x > 0.
 */
export function rotationAxes(rotate: [number, number, number]): [Vec3, Vec3, Vec3] {
  const turn = geoRotation(rotate);
  return [cartesian(turn([0, 0]) as [number, number]), cartesian(turn([90, 0]) as [number, number]), cartesian(turn([0, 90]) as [number, number])];
}
