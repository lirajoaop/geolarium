import type { Line } from "./spin";
import type { Rotation, Vec3 } from "./versor";

/** Where an orthographic globe is drawn, turned as d3's `rotate(view)` does. */
export type Camera = {
  centre: [number, number];
  radius: number;
  /** The directions of the screen, on the globe before it turns. */
  right: Vec3;
  up: Vec3;
  towards: Vec3;
};

export function cameraFor(view: Rotation, radius: number, centre: [number, number]): Camera {
  const [l, p, g] = view.map((angle) => (angle * Math.PI) / 180);
  const [cosL, sinL, cosP, sinP, cosG, sinG] = [Math.cos(l), Math.sin(l), Math.cos(p), Math.sin(p), Math.cos(g), Math.sin(g)];
  return {
    centre,
    radius,
    right: [sinL * cosG - cosL * sinP * sinG, cosL * cosG + sinL * sinP * sinG, -cosP * sinG],
    up: [cosL * sinP * cosG + sinL * sinG, cosL * sinG - sinL * sinP * cosG, cosP * cosG],
    towards: [cosL * cosP, -sinL * cosP, -sinP],
  };
}

export type Pen = Pick<CanvasPath, "moveTo" | "lineTo">;

/** How far a straight stroke may stray from the arc it stands for, in pixels. */
const STRAY = 0.05;

/**
 * Draws lines cut at the horizon and bent where an edge is long, as d3's path
 * does, for a few products per point. A closed line follows the rim between
 * the points where it leaves and comes back, by the shorter way: no country is
 * wide enough to need the longer one. It ends where it starts, without
 * closePath, which measures the whole path so far every time.
 */
export function drawLines(pen: Pen, lines: readonly Line[], { centre, radius, right, up, towards }: Camera, closed: boolean) {
  const [cx, cy] = centre;
  const [rx, ry, rz] = right;
  const [ux, uy, uz] = up;
  const [tx, ty, tz] = towards;
  /** The square of the longest chord drawn straight, in globe radii. */
  const straight = (8 * STRAY) / radius;
  // The last point as the camera sees it: right, up and towards the viewer.
  let r0 = 0;
  let u0 = 0;
  let t0 = 0;

  /** Goes on from the last point to this one, in more than one stroke when the arc shows. */
  const arcTo = (r: number, u: number, t: number) => {
    const chord = (r - r0) * (r - r0) + (u - u0) * (u - u0) + (t - t0) * (t - t0);
    if (chord > straight) {
      const strokes = Math.ceil(Math.sqrt(chord / straight));
      for (let k = 1; k < strokes; k++) {
        const mr = r0 + ((r - r0) * k) / strokes;
        const mu = u0 + ((u - u0) * k) / strokes;
        const mt = t0 + ((t - t0) * k) / strokes;
        const reach = radius / Math.hypot(mr, mu, mt);
        pen.lineTo(cx + reach * mr, cy - reach * mu);
      }
    }
    pen.lineTo(cx + radius * r, cy - radius * u);
    r0 = r;
    u0 = u;
    t0 = t;
  };

  for (const line of lines) {
    // A ring repeats its first point at the end.
    const count = line.length / 3 - (closed ? 1 : 0);
    let first = 0;
    if (closed) {
      while (first < count && line[first * 3] * tx + line[first * 3 + 1] * ty + line[first * 3 + 2] * tz <= 0) first++;
      if (first === count) continue;
    }
    // Where a closed line went behind the globe.
    let exit: [number, number] | null = null;
    const last = closed ? count : count - 1;
    for (let k = 0; k <= last; k++) {
      const i = ((first + k) % count) * 3;
      const r = line[i] * rx + line[i + 1] * ry + line[i + 2] * rz;
      const u = line[i] * ux + line[i + 1] * uy + line[i + 2] * uz;
      const t = line[i] * tx + line[i + 1] * ty + line[i + 2] * tz;
      if (k === 0) {
        if (t > 0) pen.moveTo(cx + radius * r, cy - radius * u);
      } else if (t > 0 !== t0 > 0) {
        // The arc crosses the rim where its chord does.
        const share = t0 / (t0 - t);
        const across = r0 + (r - r0) * share;
        const along = u0 + (u - u0) * share;
        const length = Math.hypot(across, along) || 1;
        const edgeR = across / length;
        const edgeU = along / length;
        if (t <= 0) {
          arcTo(edgeR, edgeU, 0);
          exit = [edgeR, edgeU];
        } else {
          if (closed && exit) {
            [r0, u0] = exit;
            t0 = 0;
            arcTo(edgeR, edgeU, 0);
          } else {
            pen.moveTo(cx + radius * edgeR, cy - radius * edgeU);
            r0 = edgeR;
            u0 = edgeU;
            t0 = 0;
          }
          arcTo(r, u, t);
        }
      } else if (t > 0) {
        arcTo(r, u, t);
      }
      r0 = r;
      u0 = u;
      t0 = t;
    }
  }
}
