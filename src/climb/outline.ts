import type { Geometry, Position } from "geojson";

/** A closed line on a flat map, as [longitude, latitude]; it may run past ±180. */
export type Outline = [number, number][];

/** More than half a turn between two points is a line that crossed the antimeridian. */
const CROSSED = 180;
/** An outline that ends this far from where it began goes around a pole. */
const AROUND = 300;

/** Undoes the jumps of a line at the antimeridian, and closes the one around a pole over it. */
export function unwrap(ring: readonly Position[]): Outline {
  let turn = 0;
  const line = ring.map(([lng, lat], i): [number, number] => {
    if (i) {
      const step = lng - ring[i - 1][0];
      if (step > CROSSED) turn -= 360;
      else if (step < -CROSSED) turn += 360;
    }
    return [lng + turn, lat];
  });
  const [first, last] = [line[0], line[line.length - 1]];
  if (Math.abs(last[0] - first[0]) > AROUND) {
    const pole = first[1] < 0 ? -90 : 90;
    line.push([last[0], pole], [first[0], pole]);
  }
  return line;
}

export function outlinesOf(geometry: Geometry): Outline[] {
  if (geometry.type === "Polygon") return geometry.coordinates.map(unwrap);
  if (geometry.type === "MultiPolygon") return geometry.coordinates.flat().map(unwrap);
  return [];
}

/** Whether a spot is inside the outlines, taken together: a hole in one leaves it out. */
export function isInside(outlines: readonly Outline[], lng: number, lat: number): boolean {
  let inside = false;
  for (const x of [lng, lng - 360, lng + 360]) {
    for (const line of outlines) {
      for (let i = 0, j = line.length - 1; i < line.length; j = i++) {
        const [a, b] = line[i];
        const [u, v] = line[j];
        if (b > lat !== v > lat && x < ((u - a) * (lat - b)) / (v - b) + a) inside = !inside;
      }
    }
  }
  return inside;
}
