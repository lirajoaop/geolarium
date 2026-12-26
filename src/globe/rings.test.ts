import { geoArea, geoOrthographic, geoPath } from "d3-geo";
import type { Feature, Geometry, Position } from "geojson";
import { describe, expect, it } from "vitest";
import { keepShapes, withoutFlatRings } from "./rings";
import type { Rotation } from "./versor";
import { loadWorld } from "./world";

const triangle: Position[] = [[0, 0], [0, 10], [10, 0], [0, 0]];
const line: Position[] = [[20, 0], [20, 1], [20, 0]];
const point: Position[] = [[30, 0], [30, 0], [30, 0], [30, 0]];

const world = await loadWorld();
const maps = [
  ["detailed", world.countries],
  ["coarse", world.coarse.countries],
] as const;

describe("withoutFlatRings", () => {
  it("drops the islands and holes that collapsed", () => {
    expect(withoutFlatRings({ type: "MultiPolygon", coordinates: [[triangle, line], [line], [point]] })).toEqual({
      type: "MultiPolygon",
      coordinates: [[triangle]],
    });
    expect(withoutFlatRings({ type: "Polygon", coordinates: [triangle, point] })).toEqual({ type: "Polygon", coordinates: [triangle] });
  });
});

describe("keepShapes", () => {
  it("takes the detailed shape only where the coarse one is gone, or nearly", () => {
    const country = (coordinates: Position[][]): Feature<Geometry> => ({
      type: "Feature",
      properties: {},
      geometry: { type: "Polygon", coordinates },
    });
    const islet: Position[] = [[0, 0], [0, 1], [1, 0], [0, 0]];
    const half: Position[] = [[0, 0], [0, 5], [10, 0], [0, 0]];
    const [gone, crumb, large, detailed] = [country([]), country([islet]), country([half]), country([triangle])];
    expect(keepShapes([gone, crumb, large], [detailed, detailed, detailed])).toEqual([detailed, detailed, large]);
  });
});

describe("the map", () => {
  // Angles from which Eswatini, Timor-Leste, Brunei, Qatar, Palestine, Andorra, Gambia and others flooded the globe.
  const rotations: Rotation[] = [
    [162.78, 62.66, -4.41],
    [145.68, 0.63, 0.65],
    [-30.24, 47.09, 18.5],
    [96.14, -61.36, 0.77],
    [-5.9, 54.12, -16.74],
    [119.05, -29, -7.76],
    [98.41, 31.83, -7.23],
    [51.47, 6.46, 16.71],
    [36.59, 31.34, 0.77],
    [-28.79, 11.18, 9.97],
    [160.18, 31.27, -13.99],
    // These two flooded the detailed map.
    [-170.21, -41.09, -16.89],
    [93.46, -4.1, 16.35],
  ];

  it.each(maps)("never fills the whole globe with one country (%s)", (_, countries) => {
    const radius = 256;
    for (const rotation of rotations) {
      const path = geoPath(geoOrthographic().scale(radius).translate([radius, radius]).rotate(rotation).precision(0.4));
      const flooding = countries.filter((f) => path.area(f) > 0.9 * Math.PI * radius ** 2);
      expect(flooding.map((f) => f.id)).toEqual([]);
    }
  });

  it("keeps while it moves a good part of every country it draws at rest", () => {
    const lost = world.countries.filter((f, i) => geoArea(world.coarse.countries[i]) < geoArea(f) / 4);
    expect(lost.map((f) => f.id)).toEqual([]);
  });
});
