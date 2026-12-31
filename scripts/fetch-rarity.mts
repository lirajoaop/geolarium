/**
 * Collects what the rarity table is built from, into scripts/rarity-sources.json:
 *   - views       median daily readers of each country's article, last 60 days, in seven Wikipedias
 *   - population  latest World Bank figure
 *
 * Uses the network, so it is not part of `npm run data`. Run with: node scripts/fetch-rarity.mts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outFile = join(here, "rarity-sources.json");
const countries: { id: string }[] = JSON.parse(
  readFileSync(join(here, "..", "src", "data", "countries.json"), "utf8"),
);

const WIKIS = ["en", "es", "fr", "de", "ru", "ar", "ja"] as const;
type Wiki = (typeof WIKIS)[number];
const DAYS = 60;
const TITLES_PER_REQUEST = 50;
const HEADERS = { "User-Agent": "geography-game-data-script/1.0", Accept: "application/json" };

/** Wikidata items the ISO code does not lead to, or leads to more than one of. */
const ITEMS: Record<string, string> = { NLD: "Q55", PSE: "Q219060", UNK: "Q1246" };
/** Articles about the country itself where the item links to a narrower one. */
const TITLES: Record<string, Partial<Record<Wiki, string>>> = {
  NLD: { fr: "Pays-Bas" },
  DNK: { fr: "Danemark" },
};
/** Not in the World Bank series. Approximate, by hand: only the order between countries counts. */
const POPULATION: Record<string, number> = { TWN: 23_400_000, VAT: 800 };
const WORLD_BANK_IDS: Record<string, string> = { UNK: "XKX" };

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function getJson<T>(url: string): Promise<T> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const response = await fetch(url, { headers: HEADERS });
    if (response.ok) return (await response.json()) as T;
    if (response.status !== 429 && response.status < 500) throw new Error(`${response.status} ${url}`);
    await wait((Number(response.headers.get("retry-after")) || 5 * (attempt + 1)) * 1000);
  }
  throw new Error(`No answer after 6 attempts: ${url}`);
}

async function fetchTitles(): Promise<Record<string, Record<Wiki, string>>> {
  const wikis = WIKIS.map((w) => `<https://${w}.wikipedia.org/>`).join(" ");
  const extra = Object.entries(ITEMS).map(([id, item]) => `("${id}" wd:${item})`).join(" ");
  const query = `SELECT ?id ?wiki ?title WHERE {
    { ?item wdt:P298 ?id . FILTER(?id NOT IN (${Object.keys(ITEMS).map((id) => `"${id}"`).join(", ")})) }
    UNION { VALUES (?id ?item) { ${extra} } }
    ?article schema:about ?item ; schema:isPartOf ?wiki ; schema:name ?title .
    VALUES ?wiki { ${wikis} } }`;
  type Row = Record<"id" | "wiki" | "title", { value: string }>;
  const { results } = await getJson<{ results: { bindings: Row[] } }>(
    `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`,
  );
  const titles: Record<string, Record<string, string>> = {};
  for (const row of results.bindings) {
    const wiki = new URL(row.wiki.value).hostname.split(".")[0];
    (titles[row.id.value] ??= {})[wiki] = row.title.value;
  }
  return Object.fromEntries(
    countries.map(({ id }) => {
      const all = { ...titles[id], ...TITLES[id] } as Record<Wiki, string>;
      const missing = WIKIS.filter((w) => !all[w]);
      if (missing.length) throw new Error(`${id} has no article in: ${missing.join(", ")}`);
      return [id, all];
    }),
  );
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 ? sorted[Math.floor(middle)] : (sorted[middle - 1] + sorted[middle]) / 2;
}

type ViewsPage = {
  continue?: Record<string, string>;
  query: { pages: { title: string; missing?: boolean; pageviews?: Record<string, number | null> }[] };
};

async function fetchViews(wiki: Wiki, titles: string[]): Promise<Map<string, number>> {
  const views = new Map<string, number>();
  for (let start = 0; start < titles.length; start += TITLES_PER_REQUEST) {
    const batch = titles.slice(start, start + TITLES_PER_REQUEST);
    const days = new Map<string, number[]>();
    let more: Record<string, string> = {};
    do {
      const params = new URLSearchParams({
        action: "query",
        format: "json",
        formatversion: "2",
        prop: "pageviews",
        pvipdays: String(DAYS),
        titles: batch.join("|"),
        ...more,
      });
      const body = await getJson<ViewsPage>(`https://${wiki}.wikipedia.org/w/api.php?${params}`);
      for (const page of body.query.pages) {
        if (page.missing) throw new Error(`${wiki}: no article "${page.title}"`);
        const counts = Object.values(page.pageviews ?? {}).filter((v): v is number => v !== null);
        if (counts.length) days.set(page.title, counts);
      }
      more = body.continue ?? {};
      await wait(300);
    } while (Object.keys(more).length);
    for (const title of batch) {
      const counts = days.get(title);
      if (!counts || counts.length < DAYS - 5) throw new Error(`${wiki}: "${title}" has ${counts?.length ?? 0} days`);
      views.set(title, median(counts));
    }
  }
  return views;
}

async function fetchPopulation(): Promise<Record<string, number>> {
  const [, rows] = await getJson<[unknown, { countryiso3code: string; value: number }[]]>(
    "https://api.worldbank.org/v2/country/all/indicator/SP.POP.TOTL?format=json&mrnev=1&per_page=400",
  );
  const byCode = new Map<string, number>(rows.map((r) => [r.countryiso3code, r.value]));
  return Object.fromEntries(
    countries.map(({ id }) => {
      const population = POPULATION[id] ?? byCode.get(WORLD_BANK_IDS[id] ?? id);
      if (!population) throw new Error(`${id} has no population`);
      return [id, population];
    }),
  );
}

const population = await fetchPopulation();
const titles = await fetchTitles();
const views: Record<string, Partial<Record<Wiki, number>>> = Object.fromEntries(countries.map(({ id }) => [id, {}]));
for (const wiki of WIKIS) {
  const byTitle = await fetchViews(wiki, countries.map(({ id }) => titles[id][wiki]));
  for (const { id } of countries) views[id][wiki] = byTitle.get(titles[id][wiki])!;
  console.log(`${wiki}: ${byTitle.size} articles`);
}

const lines = countries.map(({ id }) => `    ${JSON.stringify(id)}: ${JSON.stringify({ population: population[id], views: views[id], titles: titles[id] })}`);
writeFileSync(
  outFile,
  `{\n  "collected": "${new Date().toISOString().slice(0, 10)}",\n  "days": ${DAYS},\n  "countries": {\n${lines.join(",\n")}\n  }\n}\n`,
);
