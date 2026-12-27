import type { MultiLineString } from "geojson";
import { toLine, type Line } from "./spin";
import { cartesian, type Rotation, type Vec3 } from "./versor";

/** A circle on the globe: its centre on the unit sphere and its angular radius, in radians. */
export type Cap = { centre: Vec3; radius: number };

const angle = (a: Vec3, b: Vec3) => Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));

/**
 * A cap that holds a whole shape. Smaller than half the globe it is convex, so
 * it holds the arcs between the points too; a wider shape gets the full globe.
 */
export function capOf(lines: readonly Line[]): Cap {
  const sum: Vec3 = [0, 0, 0];
  for (const line of lines) for (let i = 0; i < line.length; i++) sum[i % 3] += line[i];
  const length = Math.hypot(...sum);
  const everywhere: Cap = { centre: [1, 0, 0], radius: Math.PI };
  if (length < 1e-9) return everywhere;
  const centre: Vec3 = [sum[0] / length, sum[1] / length, sum[2] / length];
  let nearness = 1;
  for (const line of lines) {
    for (let i = 0; i < line.length; i += 3) {
      nearness = Math.min(nearness, line[i] * centre[0] + line[i + 1] * centre[1] + line[i + 2] * centre[2]);
    }
  }
  const radius = Math.acos(Math.max(-1, nearness));
  return radius < Math.PI / 2 ? { centre, radius } : everywhere;
}

/** Strokes and joins reach this far outside their line, in CSS pixels. */
const STROKE_MARGIN = 6;

/**
 * The cap of the globe a width × height frame can show, for an orthographic
 * globe of `radius` pixels centred on `translate`: the near half of it, or
 * less when zoomed in past the frame's corners.
 */
export function visibleCap(view: Rotation, radius: number, translate: [number, number], width: number, height: number): Cap {
  const [cx, cy] = translate;
  const far = Math.hypot(Math.max(cx, width - cx), Math.max(cy, height - cy)) + STROKE_MARGIN;
  return { centre: cartesian([-view[0], -view[1]]), radius: far < radius ? Math.asin(far / radius) : Math.PI / 2 };
}

/** Whether two caps may touch. */
export const meets = (a: Cap, b: Cap) => angle(a.centre, b.centre) <= a.radius + b.radius + 1e-6;

/** Lines with the cap of each, ready to be narrowed to what a view shows. */
export type CappedLines = { lines: Line[]; caps: Cap[] };

export function cappedLines({ coordinates }: MultiLineString): CappedLines {
  const lines = coordinates.map(toLine);
  return { lines, caps: lines.map((line) => capOf([line])) };
}

export const linesIn = ({ lines, caps }: CappedLines, view: Cap): Line[] => lines.filter((_, i) => meets(caps[i], view));
