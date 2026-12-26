import type { Feature, Geometry, MultiLineString } from "geojson";
import { feature, mesh } from "topojson-client";
import type { Topology } from "topojson-specification";
import { capOf, cappedLines, type Cap, type CappedLines } from "./cull";
import { withoutFlatRings } from "./rings";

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

let coarsePromise: Promise<Shapes> | null = null;
let worldPromise: Promise<World> | null = null;

function shapesOf(json: unknown): Shapes {
  const topology = json as Topology;
  const object = topology.objects.countries;
  const collection = feature(topology, object) as unknown as { features: Feature<Geometry>[] };
  const countries = collection.features.map((f) => ({ ...f, geometry: withoutFlatRings(f.geometry) }));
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

/** The coarse copy alone, about a third of the map: enough for a globe that is only scenery. */
export function loadCoarse(): Promise<Shapes> {
  coarsePromise ??= import("@/data/world-coarse.json").then((module) => shapesOf(module.default));
  return coarsePromise;
}

/** The map is fetched once, as its own chunks, only on screens with a globe. */
export function loadWorld(): Promise<World> {
  worldPromise ??= Promise.all([import("@/data/world.json"), loadCoarse()]).then(([module, coarse]) => ({
    ...shapesOf(module.default),
    coarse,
  }));
  return worldPromise;
}
