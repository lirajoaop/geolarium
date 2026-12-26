import { geoArea } from "d3-geo";
import type { Feature, Geometry, Position } from "geojson";

/** Whether a ring has the three different points it takes to enclose an area. */
const encloses = (ring: Position[]) => new Set(ring.map(([lng, lat]) => `${lng},${lat}`)).size > 2;

/**
 * A shape without the rings that collapsed to a point or to a line there and
 * back. They have no inside, and from some angles d3 takes the rest of the
 * globe for it and fills the whole disc.
 */
export function withoutFlatRings(geometry: Geometry): Geometry {
  switch (geometry.type) {
    case "Polygon":
      return { ...geometry, coordinates: geometry.coordinates.filter(encloses) };
    case "MultiPolygon":
      return {
        ...geometry,
        coordinates: geometry.coordinates.map((rings) => rings.filter(encloses)).filter((rings) => rings.length > 0),
      };
    default:
      return geometry;
  }
}

/** A coarse country with less than this share of its area has lost its shape. */
const KEPT_SHARE = 0.25;

/** The coarse countries, with the detailed shape of each one that simplifying left with little or nothing. */
export function keepShapes(coarse: Feature<Geometry>[], detailed: Feature<Geometry>[]): Feature<Geometry>[] {
  return coarse.map((country, i) => (geoArea(country) < KEPT_SHARE * geoArea(detailed[i]) ? detailed[i] : country));
}
