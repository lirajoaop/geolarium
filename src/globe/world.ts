import type { Feature, Geometry, MultiLineString } from "geojson";
import { feature, mesh } from "topojson-client";
import { presimplify, quantile, simplify } from "topojson-simplify";
import type { Topology } from "topojson-specification";
import { capOf, cappedLines, type Cap, type CappedLines } from "./cull";
import { keepShapes, withoutFlatRings } from "./rings";

type Shapes = {
  countries: Feature<Geometry>[];
  /** The part of the globe each country takes, in the same order. */
  caps: Cap[];
  borders: CappedLines;
  /** Coastlines and borders that touch a country for which `blank` holds, each line once. */
  outline: (blank: (numeric: string) => boolean) => CappedLines;
};

/** The map as drawn at rest, and a coarser copy drawn while the globe moves. */
export type World = Shapes & { coarse: Shapes };

/** Share of the map's inner vertices kept in the copy drawn while the globe moves (arc ends always stay). */
const COARSE_SHARE = 0.1;

let worldPromise: Promise<World> | null = null;

/** `detailed` lends its shape to the countries too small to have one in this map. */
function shapesOf(topology: Topology, detailed?: Shapes): Shapes {
  const object = topology.objects.countries;
  const collection = feature(topology, object) as unknown as { features: Feature<Geometry>[] };
  const shapes = collection.features.map((f) => ({ ...f, geometry: withoutFlatRings(f.geometry) }));
  const countries = detailed ? keepShapes(shapes, detailed.countries) : shapes;
  const id = (geometry: { id?: string | number }) => String(geometry.id);
  const lines = (filter: (a: { id?: string | number }, b: { id?: string | number }) => boolean) =>
    cappedLines(mesh(topology, object as never, filter as never) as MultiLineString);
  return {
    countries,
    caps: countries.map((f) => capOf(f.geometry)),
    borders: lines((a, b) => a !== b),
    outline: (blank) => lines((a, b) => blank(id(a)) || blank(id(b))),
  };
}

/** The map is fetched once, as its own chunk, only on screens with a globe. */
export function loadWorld(): Promise<World> {
  worldPromise ??= import("@/data/world.json").then((module) => {
    const topology = module.default as unknown as Topology;
    // Simplifying keeps the arcs shared, so neighbours still meet along the same line.
    const weighted = presimplify(topology as never);
    const coarse = simplify(weighted, quantile(weighted, COARSE_SHARE)) as unknown as Topology;
    const detailed = shapesOf(topology);
    return { ...detailed, coarse: shapesOf(coarse, detailed) };
  });
  return worldPromise;
}
