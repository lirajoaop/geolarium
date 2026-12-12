import { geoArea, geoBounds, geoCentroid, geoContains, geoRotation } from "d3-geo";
import type { Feature, Geometry } from "geojson";
import { createRng, hashString } from "../engine/random";
import { cartesian, type Vec3 } from "./versor";

/**
 * The atlas fog as clouds lying on the globe: puffs scattered over a country,
 * in geographic coordinates so they turn with it and spill past its coast.
 */

/** One puff of cloud: where it sits (also as a unit vector), its radius in radians of arc, which sprite and how opaque. */
export type Puff = { lnglat: [number, number]; xyz: Vec3; radius: number; sprite: number; alpha: number };

/** Distinct puff shapes, drawn once per theme. */
export const CLOUD_SPRITES = 4;

/** Spacing between puffs in degrees: tight over small countries, loose over large ones. */
const MIN_STEP = 1.5;
const MAX_STEP = 8;
/** The shade under a puff, as a share of the sprite's side down and right. */
const SHADE_OFFSET = 0.06;
const DEG = Math.PI / 180;

const wrap = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180;

/**
 * Puffs covering a country: a jittered grid over its bounds, kept where the
 * point falls inside, each puff a little wider than the grid so they merge.
 * The same country always gets the same clouds.
 */
export function cloudPuffs(country: Feature<Geometry>): Puff[] {
  const random = createRng(hashString(String(country.id ?? "")));
  const size = Math.sqrt(geoArea(country)) / DEG;
  const step = Math.min(MAX_STEP, Math.max(MIN_STEP, size / 2.2));
  const [[west, south], [eastEdge, north]] = geoBounds(country);
  const east = eastEdge < west ? eastEdge + 360 : eastEdge;
  const puffs: Puff[] = [];
  const puff = (lnglat: [number, number], radius: number): Puff => ({
    lnglat,
    xyz: cartesian(lnglat),
    radius: radius * DEG,
    sprite: Math.floor(random() * CLOUD_SPRITES),
    alpha: 0.8 + random() * 0.2,
  });
  for (let lat = south + step / 2; lat < north; lat += step) {
    // The same spacing on the ground: longitude steps widen towards the poles.
    const stepLng = step / Math.max(0.25, Math.cos(lat * DEG));
    for (let lng = west + stepLng / 2; lng < east; lng += stepLng) {
      const point: [number, number] = [
        wrap(lng + (random() - 0.5) * stepLng * 0.6),
        Math.max(-89.9, Math.min(89.9, lat + (random() - 0.5) * step * 0.6)),
      ];
      const scale = 1.2 + random() * 0.6;
      if (geoContains(country, point)) puffs.push(puff(point, step * scale));
    }
  }
  if (puffs.length === 0) puffs.push(puff(geoCentroid(country), Math.max(size * 1.1, 0.6)));
  return puffs;
}

/**
 * A soft round puff of cloud in a square canvas of the given side: lumps of
 * blurred circles, lit on top of their own shade, which sits a little down
 * and to the right so each puff has an underside.
 */
export function cloudSprite(light: string, shade: string, side: number, seed: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const random = createRng(seed);
  const c = side / 2;
  const offset = side * SHADE_OFFSET;
  // Every lump, shade included, stays inside the canvas: distance + radius + offset never passes half the side.
  const lumps = [{ x: c, y: c, r: side * 0.28, alpha: 0.9 }];
  for (let i = 0; i < 6; i++) {
    const angle = random() * Math.PI * 2;
    const distance = random() * side * 0.18;
    const r = Math.min(side * (0.15 + random() * 0.12), c - distance - offset);
    lumps.push({ x: c + Math.cos(angle) * distance, y: c + Math.sin(angle) * distance, r, alpha: 0.55 + random() * 0.35 });
  }
  const paint = (color: string, shift: number, strength: number) => {
    // The canvas hands an opaque colour back as #rrggbb, to which a zero alpha can be added.
    ctx.fillStyle = color;
    const solid = String(ctx.fillStyle);
    const clear = `${solid}00`;
    for (const { x, y, r, alpha } of lumps) {
      const gradient = ctx.createRadialGradient(x + shift, y + shift, 0, x + shift, y + shift, r);
      gradient.addColorStop(0, solid);
      gradient.addColorStop(0.3, solid);
      gradient.addColorStop(1, clear);
      ctx.globalAlpha = alpha * strength;
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x + shift, y + shift, r, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  paint(shade, offset, 0.35);
  paint(light, 0, 1);
  return canvas;
}

/**
 * Where a globe rotation sends the x, y and z axes. A point's unit vector v
 * turns to v' = x·X + y·Y + z·Z; on the orthographic globe it then sits at
 * (v'y, −v'z) from the centre, times the scale, facing the viewer while v'x > 0.
 * Cheaper than projecting each puff through d3, every frame.
 */
export function rotationAxes(rotate: [number, number, number]): [Vec3, Vec3, Vec3] {
  const turn = geoRotation(rotate);
  return [cartesian(turn([0, 0]) as [number, number]), cartesian(turn([90, 0]) as [number, number]), cartesian(turn([0, 90]) as [number, number])];
}
