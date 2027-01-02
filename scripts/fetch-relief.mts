/**
 * Collects the relief and the official languages of each country from the CIA World Factbook
 * (public domain), into scripts/relief-sources.json:
 *   - highestM, lowestM       highest and lowest point in metres, distant islands included
 *   - threeOfficialLanguages  countries with three or more languages official nationwide, listed below by hand
 *
 * Reads a copy on disk, so it is not part of `npm run data`. Run with:
 *   git clone https://github.com/factbook/factbook.json <folder>
 *   node scripts/fetch-relief.mts <folder>
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outFile = join(here, "relief-sources.json");
const factbook = process.argv[2];
if (!factbook) throw new Error("Pass the folder of a clone of github.com/factbook/factbook.json");
const countries: { id: string; iso2: string }[] = JSON.parse(
  readFileSync(join(here, "..", "src", "data", "countries.json"), "utf8"),
);

/** Pages the internet code of the country does not lead to. */
const PAGES: Record<string, string> = { GBR: "europe/uk", PSE: "middle-east/we", UNK: "europe/kv" };
/** Mountains on the scale of The Climb (src/engine/peaks.ts), at the height they have there. */
const HIGHEST: Record<string, number> = { ARG: 6961, BRA: 2995, FRA: 4806 };
/**
 * Languages marked "(official)" in the Factbook, without the ones official only in a part of the country,
 * like Quechua and Aymara in Peru. Sign languages count. Three countries are there by laws the Factbook's
 * text on languages leaves out: Lesotho (constitution, 2025), Mali (constitution, 2023) and Malta (sign language, 2016).
 */
const THREE_OFFICIAL_LANGUAGES =
  "BDI BEL BIH BOL CHE COM ERI FJI GNQ LSO LUX MLI MLT NZL PNG RWA SGP SYC VUT ZAF ZWE".split(" ");

type Page = {
  Geography?: { Elevation?: Record<"highest point" | "lowest point", { text: string }> };
  Communications?: { "Internet country code"?: { text: string } };
};

const pages = new Map<string, Page>();
for (const region of readdirSync(factbook, { withFileTypes: true })) {
  if (!region.isDirectory() || region.name.startsWith(".")) continue;
  for (const file of readdirSync(join(factbook, region.name)).filter((name) => name.endsWith(".json"))) {
    pages.set(`${region.name}/${file.slice(0, -5)}`, JSON.parse(readFileSync(join(factbook, region.name, file), "utf8")));
  }
}

function pageOf({ id, iso2 }: { id: string; iso2: string }): string {
  if (PAGES[id]) return PAGES[id];
  const code = new RegExp(`(^|[^a-z])\\.${iso2}\\b`);
  const found = [...pages].filter(([, page]) => code.test(page.Communications?.["Internet country code"]?.text ?? ""));
  if (found.length !== 1) throw new Error(`${id} has ${found.length} pages: ${found.map(([name]) => name).join(", ")}`);
  return found[0][0];
}

/** The first number followed by metres, or the one that ends a text without the unit. */
function metres(id: string, text = ""): number {
  const plain = text.replace(/<[^>]*>|&nbsp;/g, " ").replace(/\([^)]*\)/g, " ").trim();
  const found = plain.match(/(-?\d[\d,.]*) ?m\b/) ?? plain.match(/(-?\d[\d,]*)$/);
  if (!found) throw new Error(`${id} has no height in "${text}"`);
  return Number(found[1].replace(",", ""));
}

const lines = countries.map((country) => {
  const page = pageOf(country);
  const points = pages.get(page)?.Geography?.Elevation;
  const highestM = HIGHEST[country.id] ?? metres(country.id, points?.["highest point"]?.text);
  const lowestM = metres(country.id, points?.["lowest point"]?.text);
  return `    ${JSON.stringify(country.id)}: ${JSON.stringify({ page, highestM, lowestM })}`;
});
const commit = execFileSync("git", ["-C", factbook, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
writeFileSync(
  outFile,
  `{\n  "source": "https://github.com/factbook/factbook.json",\n  "commit": "${commit}",\n` +
    `  "threeOfficialLanguages": ${JSON.stringify(THREE_OFFICIAL_LANGUAGES)},\n` +
    `  "countries": {\n${lines.join(",\n")}\n  }\n}\n`,
);
console.log(`${lines.length} countries`);
