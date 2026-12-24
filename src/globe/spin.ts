import type { Geometry, Position } from "geojson";

/** A line on the unit sphere: x, y and z of each point, one after the other. */
export type Line = Float32Array;

const RADIANS = Math.PI / 180;

export function toLine(points: readonly Position[]): Line {
  const line = new Float32Array(points.length * 3);
  points.forEach(([lng, lat], i) => {
    const ring = Math.cos(lat * RADIANS);
    line[i * 3] = ring * Math.cos(lng * RADIANS);
    line[i * 3 + 1] = ring * Math.sin(lng * RADIANS);
    line[i * 3 + 2] = Math.sin(lat * RADIANS);
  });
  return line;
}

/** The rings of a country. */
export function toRings(geometry: Geometry): Line[] {
  if (geometry.type === "Polygon") return geometry.coordinates.map(toLine);
  if (geometry.type === "MultiPolygon") return geometry.coordinates.flat().map(toLine);
  return [];
}

/** The distance from a line's first point to its farthest one, in globe radii. */
export function span(line: Line): number {
  let longest = 0;
  for (let i = 3; i < line.length; i += 3) {
    longest = Math.max(longest, Math.hypot(line[i] - line[0], line[i + 1] - line[1], line[i + 2] - line[2]));
  }
  return longest;
}

type Pen = Pick<CanvasRenderingContext2D, "moveTo" | "lineTo" | "closePath">;

/**
 * Draws lines on a globe of radius `r` centred at (r, r), turned like d3's
 * `rotate([turn, tilt])`. It costs a few products per point, far less than
 * d3's exact clipping: a ring that crosses the horizon follows the edge of the
 * globe instead, and an open line stops there.
 */
export function trace(pen: Pen, lines: readonly Line[], r: number, turn: number, tilt: number, closed: boolean) {
  const [cosTurn, sinTurn] = [Math.cos(turn * RADIANS), Math.sin(turn * RADIANS)];
  const [cosTilt, sinTilt] = [Math.cos(tilt * RADIANS), Math.sin(tilt * RADIANS)];
  /** How far towards the viewer a point is: negative behind the horizon. */
  const depth = (line: Line, i: number) => (line[i] * cosTurn - line[i + 1] * sinTurn) * cosTilt - line[i + 2] * sinTilt;
  for (const line of lines) {
    if (closed) {
      let seen = false;
      for (let i = 0; i < line.length && !seen; i += 3) seen = depth(line, i) > 0;
      if (!seen) continue;
    }
    let drawing = false;
    for (let i = 0; i < line.length; i += 3) {
      const hidden = depth(line, i) <= 0;
      if (hidden && !closed) {
        drawing = false;
        continue;
      }
      let right = line[i] * sinTurn + line[i + 1] * cosTurn;
      let up = line[i + 2] * cosTilt + (line[i] * cosTurn - line[i + 1] * sinTurn) * sinTilt;
      if (hidden) {
        const reach = Math.hypot(right, up) || 1;
        right /= reach;
        up /= reach;
      }
      if (drawing) pen.lineTo(r + r * right, r - r * up);
      else pen.moveTo(r + r * right, r - r * up);
      drawing = true;
    }
    if (closed) pen.closePath();
  }
}
