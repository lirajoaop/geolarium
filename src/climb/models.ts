import type { Gfx, Mesh } from "./gl";
import { cross, lerp, normalize, sub, type Vec3 } from "./matrix";
import { FLAGS, MOUNTAINS, PENNANT_LENGTH } from "./route";

/** Vertices as the `obj` shader takes them: place, direction it faces, spot on the surface and material. */
type Shape = { vertices: number[]; indices: number[] };
const SIZES = [3, 3, 2, 1];

/** Materials of the `obj` shader. */
const CLOTH = 0;
const WICKER = 1;
const ROPE = 2;
const FLAME = 3;
/** And one for each peak from here on. */
const FLAG = 4;

/** Size of the balloon in the scene. */
const R = 2.6;
const BASKET_TOP = -1.64;
/** Height of the poles over their peaks, and how deep they stand: the ground drawn is coarser than the real one. */
const POLE = 3.8;
const POLE_DEPTH = 3;
const PENNANT_HEIGHT = 1.8;
/** Tells a pennant from its pole, in the place of the spot across the surface. */
const CLOTH_OF_FLAG = 2;

/** A surface given by a function of two numbers from 0 to 1. */
function surface({ vertices, indices }: Shape, across: number, up: number, at: (u: number, v: number) => Vec3, material: number) {
  const first = vertices.length / 9;
  const e = 0.002;
  for (let j = 0; j <= up; j++) {
    for (let i = 0; i <= across; i++) {
      const [u, v] = [i / across, j / up];
      const top = material === CLOTH && v > 0.999;
      const alongU = sub(at(u + e, v), at(u - e, v));
      const alongV = sub(at(u, Math.min(1, v + e)), at(u, Math.max(0, v - e)));
      vertices.push(...at(u, v), ...(top ? [0, 1, 0] : normalize(cross(alongV, alongU))), u, v, material);
    }
  }
  for (let j = 0; j < up; j++) {
    for (let i = 0; i < across; i++) {
      const k = first + j * (across + 1) + i;
      indices.push(k, k + 1, k + across + 1, k + 1, k + across + 2, k + across + 1);
    }
  }
}

function box({ vertices, indices }: Shape, centre: Vec3, half: Vec3, material: number) {
  for (const axis of [0, 1, 2]) {
    for (const side of [-1, 1]) {
      const facing = [0, 0, 0];
      facing[axis] = side;
      const first = vertices.length / 9;
      const [p, q] = [(axis + 1) % 3, (axis + 2) % 3];
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const corner = [...centre];
        corner[axis] += side * half[axis];
        corner[p] += i * half[p];
        corner[q] += j * half[q];
        vertices.push(...corner, ...facing, 0.5 + i / 2, ((corner[1] - centre[1]) / half[1]) * 0.5 + 0.5, material);
      }
      indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  }
}

/** The balloon, around its own centre: sixteen panels of cloth, the basket, four ropes and the flame. */
export function balloonMesh(gfx: Gfx): Mesh {
  const shape: Shape = { vertices: [], indices: [] };
  surface(
    shape,
    160,
    48,
    (u, v) => {
      const angle = u * 2 * Math.PI;
      let radius: number;
      let y: number;
      if (v > 0.45) {
        const k = (((v - 0.45) / 0.55) * Math.PI) / 2;
        radius = Math.cos(k);
        y = Math.sin(k) * 1.02;
      } else {
        const k = v / 0.45;
        radius = 0.24 + 0.76 * Math.sin((k * Math.PI) / 2) ** 0.92;
        y = -1.12 * (1 - k) ** 1.12;
      }
      // Each panel swells between its seams.
      if (radius > 0.05) radius *= 1 + 0.035 * Math.abs(Math.sin(angle * 8));
      return [Math.cos(angle) * radius * R, y * R, Math.sin(angle) * radius * R];
    },
    CLOTH,
  );
  box(shape, [0, -1.82 * R, 0], [0.24 * R, 0.17 * R, 0.24 * R], WICKER);
  box(shape, [0, BASKET_TOP * R, 0], [0.265 * R, 0.02 * R, 0.265 * R], ROPE);
  for (const i of [-1, 1]) {
    for (const j of [-1, 1]) {
      surface(
        shape,
        6,
        1,
        (u, v) => {
          const angle = u * 2 * Math.PI;
          const out = lerp(0.22, 0.19, v) * R;
          return [i * out + Math.cos(angle) * 0.035, lerp(BASKET_TOP, -1.1, v) * R, j * out + Math.sin(angle) * 0.035];
        },
        ROPE,
      );
    }
  }
  surface(
    shape,
    14,
    10,
    (u, v) => {
      const angle = u * 2 * Math.PI;
      const radius = 0.13 * Math.sin(Math.PI * Math.min(1, v * 0.9 + 0.1)) ** 0.8 * (1 - v * 0.3) * R;
      return [Math.cos(angle) * radius, (-1.42 + v * 0.75) * R, Math.sin(angle) * radius];
    },
    FLAME,
  );
  return gfx.mesh(shape.vertices, shape.indices, SIZES);
}

/** A pole on every mountain, with a pennant that the shader hoists: the material says whose it is. */
export function flagsMesh(gfx: Gfx, ground: (x: number, z: number) => number): Mesh {
  const shape: Shape = { vertices: [], indices: [] };
  const folds = 8;
  FLAGS.forEach(({ foot: [x, z], flies: [dx, dz] }, i) => {
    const low = ground(x, z) - POLE_DEPTH;
    const high = MOUNTAINS[i][2] + POLE;
    box(shape, [x, (low + high) / 2, z], [0.07, (high - low) / 2, 0.07], FLAG + i);
    const first = shape.vertices.length / 9;
    for (let fold = 0; fold <= folds; fold++) {
      const along = fold / folds;
      for (const side of [1, -1]) {
        const y = high - 0.1 - (PENNANT_HEIGHT / 2) * (1 - side * (1 - along));
        shape.vertices.push(x + dx * along * PENNANT_LENGTH, y, z + dz * along * PENNANT_LENGTH, -dz, 0, dx, CLOTH_OF_FLAG, along, FLAG + i);
      }
    }
    for (let fold = 0; fold < folds; fold++) {
      const k = first + fold * 2;
      shape.indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  });
  return gfx.mesh(shape.vertices, shape.indices, SIZES);
}

/** A flat grid from 0 to 1, which the ground shader lifts. */
export function gridMesh(gfx: Gfx, cells: number): Mesh {
  const vertices: number[] = [];
  const indices: number[] = [];
  for (let y = 0; y <= cells; y++) for (let x = 0; x <= cells; x++) vertices.push(x / cells, y / cells);
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const k = y * (cells + 1) + x;
      indices.push(k, k + 1, k + cells + 1, k + 1, k + cells + 2, k + cells + 1);
    }
  }
  return gfx.mesh(vertices, indices, [2]);
}
