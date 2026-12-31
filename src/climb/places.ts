import { countries } from "@/lib/game-data";
import type { Vec3 } from "./matrix";

/** A country as the globe of the climb needs it. */
export type Place = {
  id: string;
  /** ISO numeric, the id of its shape on the map. */
  numeric: string;
  lat: number;
  lng: number;
  /** Too small to see on the map: it stands as a column. */
  small: boolean;
  /** How close the globe comes to show it. */
  zoom: number;
};

const SMALL_KM2 = 3000;
const SMALL_ZOOM = 2.6;
/** A country this large fills the globe well enough at zoom 1. */
const FILL_KM2 = 470_000;
const ZOOM = [1.15, 2] as const;

export const PLACES: readonly Place[] = countries.map((c) => {
  const small = c.areaKm2 < SMALL_KM2;
  return {
    id: c.id,
    numeric: c.numeric,
    lat: c.latlng[0],
    lng: c.latlng[1],
    small,
    zoom: small ? SMALL_ZOOM : Math.min(ZOOM[1], Math.max(ZOOM[0], Math.sqrt(FILL_KM2 / c.areaKm2))),
  };
});

const byId = new Map(PLACES.map((p) => [p.id, p]));
const byNumeric = new Map(PLACES.map((p) => [p.numeric, p]));
export const placeOf = (id: string): Place => byId.get(id)!;
export const placeByNumeric = (numeric: string): Place | null => byNumeric.get(numeric) ?? null;

export const RAD = Math.PI / 180;

/** Direction of a spot from the centre of the globe: y to the north, z to where the meridian 0 meets the equator. */
export function directionOf(lat: number, lng: number): Vec3 {
  return [Math.cos(lat * RAD) * Math.sin(lng * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lng * RAD)];
}
