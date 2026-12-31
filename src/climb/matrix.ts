/** Vectors and column-major 4x4 matrices, as WebGL takes them. */
export type Vec3 = [number, number, number];
export type Mat4 = Float32Array;

export const clamp = (x: number, min = 0, max = 1) => Math.min(max, Math.max(min, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export function normalize(a: Vec3): Vec3 {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
}

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return out;
}

/** The view from `eye` towards `target`, upright. */
export function lookAt(eye: Vec3, target: Vec3): Mat4 {
  const z = normalize(sub(eye, target));
  const x = normalize(cross([0, 1, 0], z));
  const y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
}

/** A perspective whose centre is moved on the screen by `shift`, in units of half the screen (right and up). */
export function perspective(fov: number, aspect: number, near: number, far: number, shift: [number, number]): Mat4 {
  const t = 1 / Math.tan(fov / 2);
  const range = near - far;
  return new Float32Array([t / aspect, 0, 0, 0, 0, t, 0, 0, -shift[0], -shift[1], (far + near) / range, -1, 0, 0, (2 * far * near) / range, 0]);
}

/** Inverse by elimination, with partial pivoting. */
export function invert(m: Mat4): Mat4 {
  const rows = Array.from({ length: 4 }, (_, r) => Array.from({ length: 8 }, (_, c) => (c < 4 ? m[c * 4 + r] : Number(c - 4 === r))));
  for (let i = 0; i < 4; i++) {
    let pivot = i;
    for (let r = i; r < 4; r++) if (Math.abs(rows[r][i]) > Math.abs(rows[pivot][i])) pivot = r;
    [rows[i], rows[pivot]] = [rows[pivot], rows[i]];
    const d = rows[i][i];
    rows[i] = rows[i].map((x) => x / d);
    for (let r = 0; r < 4; r++) {
      if (r === i) continue;
      const f = rows[r][i];
      rows[r] = rows[r].map((x, c) => x - f * rows[i][c]);
    }
  }
  return new Float32Array(Array.from({ length: 16 }, (_, k) => rows[k % 4][4 + Math.floor(k / 4)]));
}

/** Where a point of the scene lands: x and y from -1 to 1 across the screen, and its distance ahead (negative behind). */
export function project(m: Mat4, [x, y, z]: Vec3): { x: number; y: number; ahead: number } {
  const row = (r: number) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r];
  const ahead = row(3);
  return { x: row(0) / ahead, y: row(1) / ahead, ahead };
}

export const IDENTITY: Mat4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
/** Turns the scene upside down over the sea, for its reflection. */
export const MIRROR: Mat4 = new Float32Array([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
