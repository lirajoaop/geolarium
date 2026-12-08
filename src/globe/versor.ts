/**
 * Quaternion ("versor") helpers for dragging an orthographic globe: the
 * point under the pointer stays under the pointer, with no gimbal lock.
 * After Jason Davies and Mike Bostock's versor.
 */
export type Vec3 = [number, number, number];
export type Quaternion = [number, number, number, number];
export type Rotation = [number, number, number];

const rad = Math.PI / 180;
const deg = 180 / Math.PI;

/** [longitude, latitude] in degrees to a point on the unit sphere. */
export function cartesian([λ, φ]: [number, number]): Vec3 {
  const l = λ * rad;
  const p = φ * rad;
  const cosP = Math.cos(p);
  return [cosP * Math.cos(l), cosP * Math.sin(l), Math.sin(p)];
}

/** Euler rotation [λ, φ, γ] in degrees (as d3 projections use) to a quaternion. */
export function fromRotation([l, p, g]: Rotation): Quaternion {
  const l2 = (l / 2) * rad, sl = Math.sin(l2), cl = Math.cos(l2);
  const p2 = (p / 2) * rad, sp = Math.sin(p2), cp = Math.cos(p2);
  const g2 = (g / 2) * rad, sg = Math.sin(g2), cg = Math.cos(g2);
  return [
    cl * cp * cg + sl * sp * sg,
    sl * cp * cg - cl * sp * sg,
    cl * sp * cg + sl * cp * sg,
    cl * cp * sg - sl * sp * cg,
  ];
}

export function toRotation([a, b, c, d]: Quaternion): Rotation {
  return [
    Math.atan2(2 * (a * b + c * d), 1 - 2 * (b * b + c * c)) * deg,
    Math.asin(Math.max(-1, Math.min(1, 2 * (a * c - d * b)))) * deg,
    Math.atan2(2 * (a * d + b * c), 1 - 2 * (c * c + d * d)) * deg,
  ];
}

/** The rotation that carries unit vector v0 onto v1. */
export function delta(v0: Vec3, v1: Vec3): Quaternion {
  const w: Vec3 = [v0[1] * v1[2] - v0[2] * v1[1], v0[2] * v1[0] - v0[0] * v1[2], v0[0] * v1[1] - v0[1] * v1[0]];
  const l = Math.hypot(...w);
  if (!l) return [1, 0, 0, 0];
  const t = Math.acos(Math.max(-1, Math.min(1, v0[0] * v1[0] + v0[1] * v1[1] + v0[2] * v1[2]))) / 2;
  const s = Math.sin(t);
  return [Math.cos(t), (w[2] / l) * s, (-w[1] / l) * s, (w[0] / l) * s];
}

export function multiply([a1, b1, c1, d1]: Quaternion, [a2, b2, c2, d2]: Quaternion): Quaternion {
  return [
    a1 * a2 - b1 * b2 - c1 * c2 - d1 * d2,
    a1 * b2 + b1 * a2 + c1 * d2 - d1 * c2,
    a1 * c2 - b1 * d2 + c1 * a2 + d1 * b2,
    a1 * d2 + b1 * c2 - c1 * b2 + d1 * a2,
  ];
}

/** Spherical interpolation between two rotations, for smooth turns. */
export function slerp(q0: Quaternion, q1: Quaternion, t: number): Quaternion {
  let dot = q0[0] * q1[0] + q0[1] * q1[1] + q0[2] * q1[2] + q0[3] * q1[3];
  let end = q1;
  if (dot < 0) {
    dot = -dot;
    end = [-q1[0], -q1[1], -q1[2], -q1[3]];
  }
  if (dot > 0.9995) {
    const q = q0.map((v, i) => v + (end[i] - v) * t) as Quaternion;
    const n = Math.hypot(...q);
    return q.map((v) => v / n) as Quaternion;
  }
  const θ = Math.acos(dot);
  const s0 = Math.sin((1 - t) * θ) / Math.sin(θ);
  const s1 = Math.sin(t * θ) / Math.sin(θ);
  return q0.map((v, i) => v * s0 + end[i] * s1) as Quaternion;
}
