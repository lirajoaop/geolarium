import { geoArea } from "d3-geo";
import type { Feature, Geometry, Position } from "geojson";

const same = (a: Position, b: Position) => a[0] === b[0] && a[1] === b[1];

/** Whether a ring has the three different points it takes to enclose an area. */
function encloses(ring: Position[]) {
  const first = ring[0];
  const second = ring.find((point) => !same(point, first));
  return second !== undefined && ring.some((point) => !same(point, first) && !same(point, second));
}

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

/** Whether simplifying left a country with little or nothing of its shape. */
export const lostShape = (coarse: Feature<Geometry>, detailed: Feature<Geometry>) => geoArea(coarse) < KEPT_SHARE * geoArea(detailed);
