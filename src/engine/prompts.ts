import { shuffle } from "./random.ts";
import type { Country } from "./types";

/**
 * The Climb: five questions with many right answers each. The rarer
 * the answer, the higher the player climbs; five of the rarest reach the summit.
 */

/** Countries from the commonest answer to the rarest, and the hand corrections in bands. */
export type Rarity = { order: string[]; shifts: Record<string, number> };

/** How rare a right answer is, from 1 (commonest) to 5 (rarest). */
export type Band = 1 | 2 | 3 | 4 | 5;
export const BANDS = 5;

export type PromptKind = "language" | "currency" | "border" | "region" | "landlocked" | "island" | "larger" | "higher" | "populous" | "trait";

/** Kinds that take the place of another in a round, never beside it. */
const SAME_PLACE: Partial<Record<PromptKind, PromptKind>> = { higher: "larger" };

/** The kind a question counts as in a draw: a round never has two of the same. */
export const placeOf = (kind: PromptKind): PromptKind => SAME_PLACE[kind] ?? kind;

/** A right answer and its band in this question. */
export type Answer = { id: string; band: Band };

export type Prompt = {
  /** Kind and value, the same in every language: "language:spa", "larger:FRA", "trait:sparse", "landlocked". */
  id: string;
  kind: PromptKind;
  /** Language or currency code, country id, region name or trait; empty when the kind says it all. */
  value: string;
  /** Every right answer, the commonest first. */
  answers: Answer[];
  /** Never drawn, but still known: a round that already has it can be played on. */
  undrawn?: true;
};

/** Fewer answers than this can't fill the bands; more make the question too easy. */
export const MIN_ANSWERS = BANDS;
export const MAX_ANSWERS = 60;

/** A longer list names the foreign notes a country accepts, not its own currency. */
const MAX_CURRENCIES = 3;

/**
 * A comparison is drawn only if the next country up and the next one down are at
 * least this far from the one asked about: closer than that, another source could swap them.
 */
export const MIN_GAP = 0.02;

/** A comparison of highest points is drawn only if the next one up is more than this many metres higher. */
export const MIN_RISE_M = 50;

/** Sources disagree on how to divide these continents, so only the whole one is asked about. */
const UNDIVIDED_REGIONS = new Set(["Europe"]);

/** Density, in inhabitants per km². */
export const densityOf = (country: Country): number => country.population / country.areaKm2;

/** Questions on one fact each, by the end of their id. The limits are also in their texts (`path.ask.trait`). */
const TRAITS = {
  "one-neighbour": (c) => c.borders.length === 1,
  "seven-neighbours": (c) => c.borders.length >= 7,
  "three-languages": (c) => c.threeOfficialLanguages === true,
  "under-a-million": (c) => c.population < 1_000_000,
  crowded: (c) => densityOf(c) > 300,
  sparse: (c) => densityOf(c) < 10,
  "outnumbers-neighbours": (c, neighbours) => neighbours.length >= 3 && neighbours.every((n) => n.population < c.population),
  "below-sea": (c) => c.lowestM < -20,
} satisfies Record<string, (country: Country, neighbours: Country[]) => boolean>;
export type Trait = keyof typeof TRAITS;

/**
 * Splits the right answers into five even bands. A corrected country takes the
 * nearest spot of its new band and the others keep their order around it, so
 * the bands keep their sizes and none is left empty.
 */
export function gradeAnswers(ids: readonly string[], rarity: Rarity): Answer[] {
  const place = new Map(rarity.order.map((id, i) => [id, i]));
  const unknown = ids.filter((id) => !place.has(id));
  if (unknown.length) throw new Error(`No rarity for ${unknown.join(", ")}`);
  const sorted = [...ids].sort((a, b) => place.get(a)! - place.get(b)!);
  const bands = sorted.map((_, i) => Math.ceil(((i + 1) / sorted.length) * BANDS) as Band);
  const corrected = new Map<number, string>();
  sorted.forEach((id, i) => {
    const shift = rarity.shifts[id];
    if (!shift) return;
    const target = Math.min(BANDS, Math.max(1, bands[i] + shift));
    const free = bands.flatMap((band, spot) => (band === target && !corrected.has(spot) ? [spot] : []));
    if (free.length) corrected.set(free.reduce((a, b) => (Math.abs(b - i) < Math.abs(a - i) ? b : a)), id);
  });
  const moved = new Set(corrected.values());
  const others = sorted.filter((id) => !moved.has(id)).values();
  return bands.map((band, spot) => ({ id: corrected.get(spot) ?? others.next().value!, band }));
}

/**
 * Every question the data can ask, in a stable order, except the ones with too
 * few or too many answers. Comparisons too close to call come marked `undrawn`.
 */
export function buildPrompts(countries: readonly Country[], rarity: Rarity): Prompt[] {
  const prompts: Prompt[] = [];
  const add = (kind: PromptKind, value: string, isAnswer: (country: Country) => boolean, undrawn = false) => {
    const ids = countries.filter(isAnswer).map((c) => c.id);
    if (ids.length < MIN_ANSWERS || ids.length > MAX_ANSWERS) return;
    prompts.push({ id: value ? `${kind}:${value}` : kind, kind, value, answers: gradeAnswers(ids, rarity), ...(undrawn && { undrawn }) });
  };
  const addComparisons = (kind: PromptKind, of: (country: Country) => number, isClose: (mine: number, other: number) => boolean) => {
    for (const country of countries) {
      const mine = of(country);
      add(kind, country.id, (c) => of(c) > mine, countries.some((c) => c !== country && isClose(mine, of(c))));
    }
  };
  const withinGap = (mine: number, other: number) => Math.abs(other - mine) / mine < MIN_GAP;
  const values = (of: (country: Country) => string[]) => [...new Set(countries.flatMap(of))].sort();
  const languagesOf = (c: Country) => c.languages.map((l) => l.code);
  const currenciesOf = (c: Country) =>
    c.currencies.length > MAX_CURRENCIES ? [] : c.currencies.map((currency) => currency.code);
  const regionsOf = (c: Country) => (UNDIVIDED_REGIONS.has(c.region) ? [c.region] : [c.region, c.subregion]);

  for (const code of values(languagesOf)) add("language", code, (c) => languagesOf(c).includes(code));
  for (const code of values(currenciesOf)) add("currency", code, (c) => currenciesOf(c).includes(code));
  for (const name of values(regionsOf)) add("region", name, (c) => regionsOf(c).includes(name));
  for (const { id } of countries) add("border", id, (c) => c.borders.includes(id));
  add("landlocked", "", (c) => c.landlocked);
  add("island", "", (c) => c.borders.length === 0);
  addComparisons("larger", (c) => c.areaKm2, withinGap);
  addComparisons("populous", (c) => c.population, withinGap);
  addComparisons("higher", (c) => c.highestM, (mine, other) => other >= mine && other - mine <= MIN_RISE_M);
  const byId = new Map(countries.map((c) => [c.id, c]));
  for (const [trait, has] of Object.entries(TRAITS)) {
    add("trait", trait, (c) => has(c, c.borders.flatMap((id) => byId.get(id) ?? [])));
  }
  return prompts;
}

/** The questions that may be drawn. */
export const drawable = (prompts: readonly Prompt[]): Prompt[] => prompts.filter((p) => !p.undrawn);

export const PROMPTS_PER_ROUND = 5;
/** A question already asked stays out of the draw until this many others have come. */
export const RECENT_PROMPTS = 20;

/**
 * Questions for a round, each of a different kind, area and relief taken as one. Recent ones (oldest first)
 * stay out; if that leaves too few kinds, the oldest come back first.
 */
export function drawPrompts(all: readonly Prompt[], recent: readonly string[], rng: () => number): Prompt[] {
  const prompts = drawable(all);
  const kinds = [...new Set(prompts.map((p) => placeOf(p.kind)))];
  if (kinds.length < PROMPTS_PER_ROUND) throw new Error(`Only ${kinds.length} kinds of question`);
  let out = recent.slice(-RECENT_PROMPTS);
  for (;;) {
    const fresh = prompts.filter((p) => !out.includes(p.id));
    const open = kinds.filter((kind) => fresh.some((p) => placeOf(p.kind) === kind));
    if (open.length >= PROMPTS_PER_ROUND) {
      return shuffle(open, rng)
        .slice(0, PROMPTS_PER_ROUND)
        .map((kind) => {
          const pool = fresh.filter((p) => placeOf(p.kind) === kind);
          return pool[Math.floor(rng() * pool.length)];
        });
    }
    out = out.slice(1);
  }
}

/** The recent list after a round, latest last. */
export function withRecent(recent: readonly string[], round: readonly Prompt[]): string[] {
  return [...recent, ...round.map((p) => p.id)].slice(-RECENT_PROMPTS);
}

/** What the player answered to one question; no band means it was wrong. */
export type PathAnswer = { countryId: string; band: Band | null };

/** A round under way: the answers follow the order of the questions. */
export type PathRound = { prompts: Prompt[]; answers: PathAnswer[] };

export function newPathRound(prompts: Prompt[]): PathRound {
  return { prompts, answers: [] };
}

/** The question waiting for an answer, or null once the round is over. */
export function currentPrompt(round: PathRound): Prompt | null {
  return round.prompts[round.answers.length] ?? null;
}

export function isPathOver(round: PathRound): boolean {
  return currentPrompt(round) === null;
}

/** A country counts once a round, right or wrong. */
export function isUsed(round: PathRound, countryId: string): boolean {
  return round.answers.some((a) => a.countryId === countryId);
}

/** Answers the current question, one try only. A used country or a finished round changes nothing. */
export function answerPrompt(round: PathRound, countryId: string): PathRound {
  const prompt = currentPrompt(round);
  if (!prompt || isUsed(round, countryId)) return round;
  const band = prompt.answers.find((a) => a.id === countryId)?.band ?? null;
  return { ...round, answers: [...round.answers, { countryId, band }] };
}

/** Everest, in metres. */
export const SUMMIT_M = 8849;

/** Height reached so far: each band is worth the same, and five of the rarest reach the summit. */
export function altitude(answers: readonly Pick<PathAnswer, "band">[]): number {
  const bands = answers.reduce((sum, a) => sum + (a.band ?? 0), 0);
  return Math.round((SUMMIT_M * bands) / (BANDS * PROMPTS_PER_ROUND));
}

/** The rarest answer the player could still have given, to show after each question. */
export function rarestAnswer(prompt: Prompt, round: PathRound): Answer | null {
  return prompt.answers.findLast((a) => !isUsed(round, a.id)) ?? null;
}

/** Whether the questions have five different countries among their rarest answers, one for each: a perfect climb. */
export function canReachSummit(prompts: readonly Prompt[], used: readonly string[] = []): boolean {
  const [prompt, ...rest] = prompts;
  return !prompt || prompt.answers.some(({ id, band }) => band === BANDS && !used.includes(id) && canReachSummit(rest, [...used, id]));
}
