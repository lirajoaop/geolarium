/**
 * Builds the game's static data from npm packages (no network access):
 *   - src/data/countries.json  playable countries with PT/EN names and hint facts
 *   - src/data/rarity.json     countries from the commonest answer to the rarest, with hand corrections
 *   - src/data/distances.json  border-to-border distances in km, each pair once
 *   - src/data/world.json      simplified map topology the globe draws
 *   - src/data/world-coarse.json  coarser copy, drawn while the globe moves
 *   - server/internal/geo/geo.json  what the daily server needs: ids, positions, hint facts, distances
 *   - server/internal/geo/climb.json  the questions of The Climb with their right answers, for the same server
 *
 * Run with: npm run data
 */
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { feature, neighbors, quantize } from "topojson-client";
import { presimplify, quantile, simplify } from "topojson-simplify";
import type { Topology, GeometryCollection } from "topojson-specification";
import type { Feature, Geometry } from "geojson";
import { BANDS, buildPrompts } from "../src/engine/prompts.ts";
import { lostShape } from "../src/globe/rings.ts";
import { CURRENCY_NAMES, LANGUAGE_NAMES } from "./fact-names.mts";
import { PT_CAPITALS } from "./pt-capitals.mts";
import { RARITY_CORRECTIONS } from "./rarity-corrections.mts";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "src", "data");
const serverDir = join(root, "server", "internal", "geo");

type RawCountry = {
  name: { common: string; official: string };
  translations: Record<string, { common: string; official: string }>;
  altSpellings: string[];
  cca2: string;
  cca3: string;
  ccn3: string;
  unMember: boolean;
  capital: string[];
  region: string;
  subregion: string;
  latlng: [number, number];
  area: number;
  landlocked: boolean;
  borders: string[];
  languages: Record<string, string>;
  currencies: Record<string, { name: string; symbol?: string }>;
};

/** Playable besides UN members: the two permanent observer states, Taiwan and Kosovo. */
const EXTRA_PLAYABLE = new Set(["VAT", "PSE", "TWN", "UNK"]);
/**
 * Kosovo has no ISO 3166-1 numeric code: give it one from the user-assigned
 * range (900-999), on both the country and its world-atlas shape.
 */
const KOSOVO_NUMERIC = "900";
/** Subregions where the dataset differs from the UN's (M49), which the game follows here. */
const SUBREGIONS: Record<string, string> = {
  SSD: "Eastern Africa",
};
/** The dataset names the local variety of German in these two; people there read, write and learn German. */
const GERMAN_VARIETIES: Record<string, string> = { AUT: "bar", CHE: "gsw" };
/** Currencies the dataset leaves blank. */
const CURRENCIES: Record<string, RawCountry["currencies"]> = {
  FSM: { USD: { name: "United States dollar", symbol: "$" } },
};
/** Money out of use that the dataset still lists, and what is used in its place. */
const REPLACED_CURRENCIES: Record<string, { code: string; name: string; symbol: string }> = {
  BGN: { code: "EUR", name: "Euro", symbol: "€" },
  CUC: { code: "CUP", name: "Cuban peso", symbol: "$" },
  SLL: { code: "SLE", name: "Sierra Leonean leone", symbol: "Le" },
  ZWB: { code: "ZWG", name: "Zimbabwe gold", symbol: "ZiG" },
};
/**
 * PT-BR names where the dataset has the Portugal spelling (acute accent where
 * Brazil uses a circumflex, Irão for Irã), a typo or a name Brazil does not use
 * (Ilha Formosa). The old name stays as an alias, so guesses keep working.
 */
const PT_BR_NAMES: Record<string, string> = {
  ARM: "Armênia",
  AZE: "Azerbaijão",
  BHR: "Barein",
  BLR: "Bielorrússia",
  BWA: "Botsuana",
  DJI: "Djibuti",
  EST: "Estônia",
  IRN: "Irã",
  KEN: "Quênia",
  LVA: "Letônia",
  MCO: "Mônaco",
  MDG: "Madagascar",
  CZE: "Tchéquia",
  MKD: "Macedônia do Norte",
  MWI: "Malaui",
  NLD: "Países Baixos",
  PER: "Peru",
  PNG: "Papua-Nova Guiné",
  POL: "Polônia",
  ROU: "Romênia",
  SVN: "Eslovênia",
  SWZ: "Essuatíni",
  TKM: "Turcomenistão",
  TTO: "Trinidad e Tobago",
  TWN: "Taiwan",
  VCT: "São Vicente e Granadinas",
  VNM: "Vietnã",
  YEM: "Iêmen",
  ZWE: "Zimbábue",
};
/** English names the dataset still gives in a form the country dropped. */
const EN_NAMES: Record<string, string> = {
  CPV: "Cabo Verde",
};
/** Land borders the dataset misses: French Guiana is part of France itself. */
const EXTRA_BORDERS: [string, string][] = [
  ["FRA", "BRA"],
  ["FRA", "SUR"],
];
/** Neighbours the dataset lists across water. */
const NOT_BORDERS: [string, string][] = [["LKA", "IND"]];
const EARTH_RADIUS_KM = 6371;
/** Fraction of map vertices kept for the distance computation. */
const SIMPLIFY_QUANTILE = 0.2;
/** Fraction of map vertices kept for the drawn globe: detailed enough to zoom. */
const DRAW_QUANTILE = 0.25;
/** Share of the drawn map's inner vertices kept in the coarser copy (arc ends always stay). */
const COARSE_SHARE = 0.1;

const rawCountries: RawCountry[] = require("world-countries/dist/countries.json");
const topology = require("world-atlas/countries-50m.json") as Topology<{
  countries: GeometryCollection<{ name: string }>;
}>;

for (const g of topology.objects.countries.geometries) {
  if (g.properties && "name" in g.properties && g.properties.name === "Kosovo") g.id = KOSOVO_NUMERIC;
}
for (const c of rawCountries) {
  if (c.cca3 === "UNK") c.ccn3 = KOSOVO_NUMERIC;
  c.subregion = SUBREGIONS[c.cca3] ?? c.subregion;
  c.currencies = Object.fromEntries(
    Object.entries(CURRENCIES[c.cca3] ?? c.currencies).map(([code, currency]) => {
      const { code: current, ...rest } = REPLACED_CURRENCIES[code] ?? { code, ...currency };
      return [current, rest];
    }),
  );
  const variety = GERMAN_VARIETIES[c.cca3];
  if (variety) {
    c.languages = Object.fromEntries(Object.entries(c.languages).map(([code, name]) => (code === variety ? ["deu", "German"] : [code, name])));
  }
}

const playable = rawCountries
  .filter((c) => c.unMember || EXTRA_PLAYABLE.has(c.cca3))
  .sort((a, b) => a.cca3.localeCompare(b.cca3));
const playableIds = new Set(playable.map((c) => c.cca3));

// --- Geometry: simplify, then index each country's vertices as unit vectors.
const simplified = simplify(
  presimplify(topology as never),
  quantile(presimplify(topology as never), SIMPLIFY_QUANTILE),
) as typeof topology;
const geometries = simplified.objects.countries.geometries;
const geometryIndexByNumeric = new Map<string, number>();
geometries.forEach((g, i) => {
  if (g.id !== undefined) geometryIndexByNumeric.set(String(g.id), i);
});

function toUnitVector([lon, lat]: number[]): [number, number, number] {
  const λ = (lon * Math.PI) / 180;
  const φ = (lat * Math.PI) / 180;
  return [Math.cos(φ) * Math.cos(λ), Math.cos(φ) * Math.sin(λ), Math.sin(φ)];
}

function collectPositions(geometry: Geometry, out: number[][]): void {
  switch (geometry.type) {
    case "Polygon":
      geometry.coordinates.forEach((ring) => out.push(...ring));
      break;
    case "MultiPolygon":
      geometry.coordinates.forEach((poly) => poly.forEach((ring) => out.push(...ring)));
      break;
    case "GeometryCollection":
      geometry.geometries.forEach((g) => collectPositions(g, out));
      break;
    default:
      break;
  }
}

const vertices: Float64Array[] = playable.map((country) => {
  const index = geometryIndexByNumeric.get(country.ccn3);
  const positions: number[][] = [];
  if (index !== undefined) {
    const f = feature(simplified, geometries[index]) as Feature;
    collectPositions(f.geometry, positions);
  }
  // Countries too small for the 50m map (e.g. Tuvalu) fall back to one point.
  if (positions.length === 0) positions.push([country.latlng[1], country.latlng[0]]);
  const flat = new Float64Array(positions.length * 3);
  positions.forEach((p, i) => flat.set(toUnitVector(p), i * 3));
  return flat;
});

// --- Adjacency: land borders from the dataset plus arcs shared on the map.
const n = playable.length;
const adjacent = new Set<string>();
const pairKey = (i: number, j: number) => (i < j ? `${i}:${j}` : `${j}:${i}`);
const indexById = new Map(playable.map((c, i) => [c.cca3, i]));
const isPair = (a: string, b: string) => ([x, y]: [string, string]) => (x === a && y === b) || (x === b && y === a);
playable.forEach((c, i) =>
  c.borders.forEach((b) => {
    const j = indexById.get(b);
    if (j !== undefined && !NOT_BORDERS.some(isPair(c.cca3, b))) adjacent.add(pairKey(i, j));
  }),
);
const mapNeighbors = neighbors(geometries as never) as number[][];
const playableIndexByGeometry = new Map<number, number>();
playable.forEach((c, i) => {
  const g = geometryIndexByNumeric.get(c.ccn3);
  if (g !== undefined) playableIndexByGeometry.set(g, i);
});
mapNeighbors.forEach((list, g) => {
  const i = playableIndexByGeometry.get(g);
  if (i === undefined) return;
  list.forEach((h) => {
    const j = playableIndexByGeometry.get(h);
    if (j !== undefined) adjacent.add(pairKey(i, j));
  });
});

// --- Distance matrix: minimum great-circle distance between any two vertices.
function minDistanceKm(a: Float64Array, b: Float64Array): number {
  let best = -1;
  for (let i = 0; i < a.length; i += 3) {
    const ax = a[i], ay = a[i + 1], az = a[i + 2];
    for (let j = 0; j < b.length; j += 3) {
      const dot = ax * b[j] + ay * b[j + 1] + az * b[j + 2];
      if (dot > best) best = dot;
    }
  }
  return Math.acos(Math.min(1, best)) * EARTH_RADIUS_KM;
}

const km = new Array<number>(n * n).fill(0);
const started = Date.now();
for (let i = 0; i < n; i++) {
  for (let j = i + 1; j < n; j++) {
    const d = adjacent.has(pairKey(i, j)) ? 0 : Math.round(minDistanceKm(vertices[i], vertices[j]));
    km[i * n + j] = d;
    km[j * n + i] = d;
  }
}

// --- Population and readers of each country, collected by scripts/fetch-rarity.mts.
type RaritySource = { population: number; views: Record<string, number> };
const raritySources: Record<string, RaritySource> = JSON.parse(
  readFileSync(join(root, "scripts", "rarity-sources.json"), "utf8"),
).countries;
const rarityIds = playable.map((c) => c.cca3);
const unsourced = rarityIds.filter((id) => !raritySources[id]);
if (unsourced.length) throw new Error(`Run scripts/fetch-rarity.mts, no rarity sources for: ${unsourced.join(", ")}`);

// --- Relief and official languages, collected by scripts/fetch-relief.mts.
const relief: { threeOfficialLanguages: string[]; countries: Record<string, { highestM: number; lowestM: number }> } = JSON.parse(
  readFileSync(join(root, "scripts", "relief-sources.json"), "utf8"),
);
const noRelief = playable.map((c) => c.cca3).filter((id) => {
  const { highestM, lowestM } = relief.countries[id] ?? {};
  return !Number.isFinite(highestM) || !Number.isFinite(lowestM);
});
if (noRelief.length) throw new Error(`Run scripts/fetch-relief.mts, no relief sources for: ${noRelief.join(", ")}`);
const unknownOfficial = relief.threeOfficialLanguages.filter((id) => !playableIds.has(id));
if (unknownOfficial.length) throw new Error(`Official languages for unknown countries: ${unknownOfficial.join(", ")}`);

// --- Country records.
// Language and currency names are resolved here, with Node's full ICU data,
// because phone browsers ship trimmed locale data and fall back to raw codes.
const INTL_TAGS = { pt: "pt-BR", en: "en" } as const;
const unnamed = new Set<string>();
function factName(type: "language" | "currency", code: string, manual: typeof LANGUAGE_NAMES) {
  const names = { pt: "", en: "" };
  for (const locale of ["pt", "en"] as const) {
    const intl = new Intl.DisplayNames([INTL_TAGS[locale]], { type, fallback: "none" });
    let canonical: string | undefined;
    try {
      canonical = type === "language" ? Intl.getCanonicalLocales(code)[0] : code;
    } catch {
      canonical = code;
    }
    let name = manual[code]?.[locale] ?? (canonical ? manual[canonical]?.[locale] : undefined);
    if (!name) {
      try {
        const fromIntl = intl.of(code);
        if (fromIntl && fromIntl !== code && fromIntl !== canonical) name = fromIntl;
      } catch {
        // Not a valid code for Intl: left unnamed.
      }
    }
    if (!name) unnamed.add(`${type} ${code} (${locale})`);
    names[locale] = name ?? code;
  }
  return names;
}
const unknownCapitals = Object.keys(PT_CAPITALS).filter((id) => !playableIds.has(id));
if (unknownCapitals.length) throw new Error(`PT_CAPITALS has unknown countries: ${unknownCapitals.join(", ")}`);
function bordersOf(country: RawCountry): string[] {
  const extra = playable.map((c) => c.cca3).filter((id) => EXTRA_BORDERS.some(isPair(country.cca3, id)));
  return [...new Set([...country.borders, ...extra])].filter(
    (id) => playableIds.has(id) && !NOT_BORDERS.some(isPair(country.cca3, id)),
  );
}
const isLatin = (s: string) => /^[\p{Script=Latin}\p{N}\s.'’,()-]+$/u.test(s);
const countries = playable.map((c) => {
  const datasetPt = c.translations.por?.common ?? c.name.common;
  const ptName = PT_BR_NAMES[c.cca3] ?? datasetPt;
  const enName = EN_NAMES[c.cca3] ?? c.name.common;
  const aliases = new Set<string>(
    [
      c.name.official,
      c.translations.por?.official,
      ...c.altSpellings,
      // Keep the Portugal spelling as a guess that still counts.
      ...(ptName !== datasetPt ? [datasetPt] : []),
      ...(enName !== c.name.common ? [c.name.common] : []),
    ].filter((s): s is string => Boolean(s) && isLatin(s!) && s!.length >= 2),
  );
  const ptCapital = PT_CAPITALS[c.cca3];
  if (ptCapital?.length !== c.capital.length) {
    throw new Error(`PT_CAPITALS.${c.cca3} must name ${c.capital.length}: ${c.capital.join(", ")}`);
  }
  return {
    id: c.cca3,
    iso2: c.cca2.toLowerCase(),
    numeric: c.ccn3,
    name: { pt: ptName, en: enName },
    aliases: [...aliases],
    capital: { pt: ptCapital, en: c.capital },
    region: c.region,
    subregion: c.subregion,
    latlng: c.latlng,
    areaKm2: c.area,
    population: raritySources[c.cca3].population,
    highestM: relief.countries[c.cca3].highestM,
    lowestM: relief.countries[c.cca3].lowestM,
    landlocked: c.landlocked,
    borders: bordersOf(c),
    languages: Object.keys(c.languages).map((code) => ({
      code,
      name: factName("language", code, LANGUAGE_NAMES),
    })),
    ...(relief.threeOfficialLanguages.includes(c.cca3) && { threeOfficialLanguages: true as const }),
    currencies: Object.entries(c.currencies).map(([code, cur]) => ({
      code,
      name: factName("currency", code, CURRENCY_NAMES),
      symbol: cur.symbol ?? null,
    })),
    onMap: geometryIndexByNumeric.has(c.ccn3),
  };
});

for (const c of countries) {
  const oneSided = c.borders.filter((id) => !countries.find((other) => other.id === id)!.borders.includes(c.id));
  if (oneSided.length) throw new Error(`${c.id} borders ${oneSided.join(", ")}, but not the other way round`);
}
if (unnamed.size) throw new Error(`Add to scripts/fact-names.mts: ${[...unnamed].join(", ")}`);

// --- Rarity: two parts the median place among readers in each Wikipedia, one
// part the place in population. The lower the score, the commoner the answer.
const unknownCorrections = Object.keys(RARITY_CORRECTIONS).filter((id) => !playableIds.has(id));
if (unknownCorrections.length) throw new Error(`Rarity corrections for unknown countries: ${unknownCorrections.join(", ")}`);
/** Each country's place, 1 for the largest value. */
function places(valueOf: (source: RaritySource) => number): Map<string, number> {
  const sorted = [...rarityIds].sort((a, b) => valueOf(raritySources[b]) - valueOf(raritySources[a]));
  return new Map(sorted.map((id, i) => [id, i + 1]));
}
const byPopulation = places((source) => source.population);
const byReaders = Object.keys(raritySources[rarityIds[0]].views).map((wiki) => places((source) => source.views[wiki]));
const rarityScore = (id: string) => {
  const readers = byReaders.map((wiki) => wiki.get(id)!).sort((a, b) => a - b);
  return 2 * readers[(readers.length - 1) / 2] + byPopulation.get(id)!;
};
const rarity = {
  order: [...rarityIds].sort((a, b) => rarityScore(a) - rarityScore(b)),
  shifts: Object.fromEntries(Object.entries(RARITY_CORRECTIONS).map(([id, { shift }]) => [id, shift])),
};

// --- Drawn map: simplified, stripped of names (they would spoil the answer)
// and re-quantized so the file stays small.
const drawPresimplified = presimplify(structuredClone(topology) as never);
const drawn = simplify(drawPresimplified, quantile(drawPresimplified, DRAW_QUANTILE)) as unknown as {
  arcs: number[][][];
  objects: { countries: GeometryCollection; land?: unknown };
};
drawn.objects.countries.geometries.forEach((g) => delete g.properties);
delete drawn.objects.land;
drawn.arcs.forEach((arc) => arc.forEach((point) => (point.length = 2)));
const world = quantize(drawn as never, 1e5);

// --- Coarser copy, drawn while the globe moves. Simplifying keeps the arcs
// shared, so neighbours still meet along the same line, and the countries too
// small to survive it keep every point.
type Weighted = { arcs: number[][][]; bbox?: number[]; objects: { countries: GeometryCollection } };
const shapes = (map: unknown) =>
  (feature(map as never, (map as Weighted).objects.countries as never) as unknown as { features: Feature<Geometry>[] }).features;
const arcsOf = (geometry: unknown) => ((geometry as { arcs?: unknown[] }).arcs ?? []).flat(Infinity as 1) as unknown as number[];
const weighted = presimplify(world as never) as unknown as Weighted;
const minWeight = quantile(weighted as never, COARSE_SHARE);
const detailedShapes = shapes(world);
const lost = shapes(simplify(weighted as never, minWeight)).map((country, i) => lostShape(country, detailedShapes[i]));
weighted.objects.countries.geometries.forEach((geometry, i) => {
  if (!lost[i]) return;
  for (const arc of arcsOf(geometry)) weighted.arcs[arc < 0 ? ~arc : arc].forEach((point) => (point[2] = Infinity));
});
const coarse = simplify(weighted as never, minWeight) as unknown as Weighted;
coarse.arcs.forEach((arc) => arc.forEach((point) => (point.length = 2)));
const worldCoarse = quantize(coarse as never, (world as unknown as { transform: never }).transform);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "world.json"), JSON.stringify(world) + "\n");
writeFileSync(join(outDir, "world-coarse.json"), JSON.stringify(worldCoarse) + "\n");
writeFileSync(join(outDir, "countries.json"), JSON.stringify(countries, null, 2) + "\n");
writeFileSync(join(outDir, "rarity.json"), JSON.stringify(rarity) + "\n");
// Every page with a distance downloads these: a pair is the same both ways, so it goes once.
const ids = playable.map((c) => c.cca3);
const pairs = ids.flatMap((_, i) => km.slice(i * ids.length + i + 1, (i + 1) * ids.length));
writeFileSync(join(outDir, "distances.json"), JSON.stringify({ ids, km: pairs }) + "\n");

// The daily server knows each country's position and hint facts, never names or aliases.
mkdirSync(serverDir, { recursive: true });
writeFileSync(
  join(serverDir, "geo.json"),
  JSON.stringify({
    countries: countries.map((c) => ({
      id: c.id,
      iso2: c.iso2,
      lat: c.latlng[0],
      lng: c.latlng[1],
      subregion: c.subregion,
      languages: c.languages.map((l) => l.code),
      currencies: c.currencies.map((cur) => cur.code),
      initial: { pt: c.name.pt.charAt(0).toLocaleUpperCase("pt"), en: c.name.en.charAt(0).toLocaleUpperCase("en") },
    })),
    km,
  }) + "\n",
);

// The right answers of each question by band, from the commonest to the rarest. One question a line, so a change is easy to read.
const questions = buildPrompts(countries, rarity).map(({ id, undrawn, answers }) =>
  JSON.stringify({ id, undrawn, bands: Array.from({ length: BANDS }, (_, i) => answers.filter((a) => a.band === i + 1).map((a) => a.id)) }),
);
writeFileSync(join(serverDir, "climb.json"), `[\n${questions.join(",\n")}\n]\n`);

console.log(
  `${countries.length} countries, ${countries.filter((c) => !c.onMap).length} without map shape, ` +
    `${adjacent.size} adjacent pairs, matrix in ${Date.now() - started} ms`,
);
