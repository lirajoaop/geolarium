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

/** Runs `load` once and keeps what it gave; one that failed is tried again by the next globe. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let promise: Promise<T> | null = null;
  return () =>
    (promise ??= load().catch((error) => {
      promise = null;
      throw error;
    }));
}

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
export const loadCoarse = once(() => import("@/data/world-coarse.json").then((module) => shapesOf(module.default)));

/** The map is fetched once, as its own chunks, only on screens with a globe. */
export const loadWorld = once(async (): Promise<World> => {
  const [module, coarse] = await Promise.all([import("@/data/world.json"), loadCoarse()]);
  return { ...shapesOf(module.default), coarse };
});
