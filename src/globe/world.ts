import type { Feature, Geometry, MultiLineString } from "geojson";
import { feature, mesh } from "topojson-client";
import type { Topology } from "topojson-specification";
import { capOf, cappedLines, type Cap, type CappedLines } from "./cull";
import { withoutFlatRings } from "./rings";
import { toRings, type Line } from "./spin";

export type Shapes = {
  countries: Feature<Geometry>[];
  /** The rings of each country, ready to draw, in the same order. */
  rings: Line[][];
  /** The part of the globe each country takes, in the same order. */
  caps: Cap[];
  borders: CappedLines;
  /** Coastlines and borders that touch a country for which `blank` holds, each line once. */
  outline: (blank: (numeric: string) => boolean) => CappedLines;
};

/** Runs `load` once and keeps what it gave; one that failed is tried again by the next globe. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let promise: Promise<T> | null = null;
  return () =>
    (promise ??= load().catch((error) => {
      promise = null;
      throw error;
    }));
}

/** Lets the page answer a tap between two steps of a long job. */
const breathe = () => new Promise((resolve) => setTimeout(resolve));

async function shapesOf(json: unknown): Promise<Shapes> {
  const topology = json as Topology;
  const object = topology.objects.countries;
  const collection = feature(topology, object) as unknown as { features: Feature<Geometry>[] };
  const countries = collection.features.map((f) => ({ ...f, geometry: withoutFlatRings(f.geometry) }));
  await breathe();
  const rings = countries.map((f) => toRings(f.geometry));
  await breathe();
  const id = (geometry: { id?: string | number }) => String(geometry.id);
  const lines = (filter: (a: { id?: string | number }, b: { id?: string | number }) => boolean) =>
    cappedLines(mesh(topology, object as never, filter as never) as MultiLineString);
  return {
    countries,
    rings,
    caps: rings.map(capOf),
    borders: lines((a, b) => a !== b),
    outline: (blank) => lines((a, b) => blank(id(a)) || blank(id(b))),
  };
}

/** The coarse map, about a third of the detailed one: drawn first, while a globe moves, and on one that is only scenery. */
export const loadCoarse = once(() => import("@/data/world-coarse.json").then((module) => shapesOf(module.default)));

/** Fetches the detailed map as its own chunk, only on screens with a globe. */
export const fetchDetailed = once(() => import("@/data/world.json"));

/** The map drawn at rest. Preparing it takes a while: ask for it when nothing moves. */
export const loadDetailed = once(() => fetchDetailed().then((module) => shapesOf(module.default)));
