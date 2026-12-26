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

const isEmpty = (geometry: Geometry) => "coordinates" in geometry && geometry.coordinates.length === 0;

/** The coarse countries, each one that simplifying left without a shape in its detailed one. */
export function keepShapes(coarse: Feature<Geometry>[], detailed: Feature<Geometry>[]): Feature<Geometry>[] {
  return coarse.map((country, i) => (isEmpty(country.geometry) ? detailed[i] : country));
}
