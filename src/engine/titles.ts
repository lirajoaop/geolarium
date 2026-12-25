import { applyEvent, cardKey, compareEvents } from "./events";
import { isMastered, type Card } from "./leitner";
import type { Progress } from "./progress";
import { FACETS, type Country, type Facet } from "./types";

/**
 * Titles the player unlocks. A ladder per continent and for the whole world
 * (Traveller: every country discovered; Connoisseur: one category mastered in
 * every country; Cartographer: both), plus milestones. Derived from the event
 * log and the daily rounds; once reached, a title stays, even if a card later
 * drops back from mastered.
 */

export const RUNGS = ["traveller", "connoisseur", "cartographer"] as const;
export type Rung = (typeof RUNGS)[number];

/** The continents of the ladder, as the dataset names them, and the world. */
export const SCOPES = ["Africa", "Americas", "Asia", "Europe", "Oceania", "world"] as const;
export type Scope = (typeof SCOPES)[number];

export const MILESTONES = [
  "firstColour",
  "roundTheWorld",
  "neighbourhood",
  "halfTheWorld",
  "flagEye",
  "innerCompass",
  "onTheRoad",
  "atlasHabit",
  "bullseye",
  "flagFirst",
  "archipelago",
  "solidGround",
  "smallWonders",
] as const;
export type Milestone = (typeof MILESTONES)[number];

export type TitleId = `${Rung}:${Scope}` | Milestone;

export type Title = { kind: "ladder"; id: TitleId; rung: Rung; scope: Scope } | { kind: "milestone"; id: TitleId; milestone: Milestone };

export const TITLES: readonly Title[] = [
  ...SCOPES.flatMap((scope) => RUNGS.map((rung): Title => ({ kind: "ladder", id: `${rung}:${scope}`, rung, scope }))),
  ...MILESTONES.map((milestone): Title => ({ kind: "milestone", id: milestone, milestone })),
];

export const isTitleId = (v: unknown): v is TitleId => TITLES.some((title) => title.id === v);

/** Thresholds of the milestones that count. */
export const MILESTONE_NEED = {
  flagEye: 25,
  innerCompass: 25,
  onTheRoad: 7,
  atlasHabit: 30,
  bullseyeGuesses: 3,
  flagFirst: 10,
} as const;

/** Subregions whose countries are islands, for the archipelago milestone. */
const ISLAND_SUBREGIONS = new Set(["Caribbean", "Melanesia", "Micronesia", "Polynesia"]);

/**
 * Where a title stands: reached or not, how far along (e.g. 9 of 13) and, once
 * earned, its place in the order the titles were reached (0 is the first).
 */
export type TitleState = { title: Title; earned: boolean; have: number; need: number; order: number | null };

type Groups = { totals: Map<string, number>; ofCountry: Map<string, string[]> };

const WORLD = "world";
const regionGroup = (region: string) => `region:${region}`;
const subregionGroup = (subregion: string) => `sub:${subregion}`;

function groupsOf(countries: readonly Country[], isSmall: (country: Country) => boolean): Groups {
  const totals = new Map<string, number>();
  const ofCountry = new Map<string, string[]>();
  for (const country of countries) {
    const groups = [WORLD, regionGroup(country.region), subregionGroup(country.subregion)];
    if (country.landlocked) groups.push("landlocked");
    if (isSmall(country)) groups.push("small");
    if (ISLAND_SUBREGIONS.has(country.subregion)) groups.push("islands");
    ofCountry.set(country.id, groups);
    for (const g of groups) totals.set(g, (totals.get(g) ?? 0) + 1);
  }
  return { totals, ofCountry };
}

/** Running counts per group while the log replays. */
class Counts {
  discovered = new Map<string, number>();
  mastered: Record<Facet, Map<string, number>> = { flag: new Map(), location: new Map() };
  both = new Map<string, number>();

  static add(map: Map<string, number>, groups: readonly string[], by: number) {
    for (const g of groups) map.set(g, (map.get(g) ?? 0) + by);
  }
}

type DailyFacts = { bestStreak: number; bullseyes: number; flagFirsts: number };

const NO_DAILY: DailyFacts = { bestStreak: 0, bullseyes: 0, flagFirsts: 0 };

/** The daily milestones' counts as each day with a win leaves them, oldest first. */
function dailyFactsByDay(progress: Progress): { day: number; facts: DailyFacts }[] {
  const { hotcold, flag } = progress.daily;
  const days = [...new Set([...Object.keys(hotcold), ...Object.keys(flag)])]
    .map(Number)
    .filter((day) => hotcold[day]?.status === "won" || flag[day]?.status === "won")
    .sort((a, b) => a - b);
  let facts = NO_DAILY;
  let run = 0;
  return days.map((day, i) => {
    run = i > 0 && days[i - 1] === day - 1 ? run + 1 : 1;
    const bullseye = hotcold[day]?.status === "won" && hotcold[day].guesses.length <= MILESTONE_NEED.bullseyeGuesses;
    const flagFirst = flag[day]?.status === "won" && flag[day].guesses.length === 1;
    facts = {
      bestStreak: Math.max(facts.bestStreak, run),
      bullseyes: facts.bullseyes + (bullseye ? 1 : 0),
      flagFirsts: facts.flagFirsts + (flagFirst ? 1 : 0),
    };
    return { day, facts };
  });
}

/** How far a title is, given the counts so far. */
function measure(title: Title, counts: Counts, groups: Groups, daily: DailyFacts): { have: number; need: number } {
  const get = (map: Map<string, number>, g: string) => map.get(g) ?? 0;
  const total = (g: string) => groups.totals.get(g) ?? 0;
  if (title.kind === "ladder") {
    const g = title.scope === "world" ? WORLD : regionGroup(title.scope);
    const have =
      title.rung === "traveller"
        ? get(counts.discovered, g)
        : title.rung === "connoisseur"
          ? Math.max(...FACETS.map((f) => get(counts.mastered[f], g)))
          : get(counts.both, g);
    return { have, need: total(g) };
  }
  switch (title.milestone) {
    case "firstColour":
      return { have: Math.min(1, get(counts.discovered, WORLD)), need: 1 };
    case "roundTheWorld": {
      const regions = [...groups.totals.keys()].filter((g) => g.startsWith("region:"));
      return { have: regions.filter((g) => get(counts.discovered, g) > 0).length, need: regions.length };
    }
    case "neighbourhood": {
      // The subregion closest to complete stands for the milestone; on a tie, the one with more found.
      let best = { have: 0, need: Infinity };
      for (const [g, need] of groups.totals) {
        if (!g.startsWith("sub:")) continue;
        const have = get(counts.discovered, g);
        if (need - have < best.need - best.have || (need - have === best.need - best.have && have > best.have)) {
          best = { have, need };
        }
      }
      return best;
    }
    case "halfTheWorld":
      return { have: get(counts.discovered, WORLD), need: Math.ceil(total(WORLD) / 2) };
    case "flagEye":
      return { have: get(counts.mastered.flag, WORLD), need: MILESTONE_NEED.flagEye };
    case "innerCompass":
      return { have: get(counts.mastered.location, WORLD), need: MILESTONE_NEED.innerCompass };
    case "onTheRoad":
      return { have: daily.bestStreak, need: MILESTONE_NEED.onTheRoad };
    case "atlasHabit":
      return { have: daily.bestStreak, need: MILESTONE_NEED.atlasHabit };
    case "bullseye":
      return { have: Math.min(1, daily.bullseyes), need: 1 };
    case "flagFirst":
      return { have: daily.flagFirsts, need: MILESTONE_NEED.flagFirst };
    case "archipelago":
      return { have: get(counts.discovered, "islands"), need: total("islands") };
    case "solidGround":
      return { have: get(counts.discovered, "landlocked"), need: total("landlocked") };
    case "smallWonders":
      return { have: get(counts.discovered, "small"), need: total("small") };
  }
}

const reached = ({ have, need }: { have: number; need: number }) => need > 0 && have >= need;

/**
 * Every title and where it stands. Replays the log so a title reached at any
 * point stays earned; `have` is the current count, capped at `need` once earned.
 * Daily rounds keep no time, so their milestones come after the day's answers.
 */
export function titleStates(
  progress: Progress,
  countries: readonly Country[],
  isSmall: (country: Country) => boolean,
): TitleState[] {
  const groups = groupsOf(countries, isSmall);
  const dailyDays = dailyFactsByDay(progress);
  let daily = NO_DAILY;
  let nextDaily = 0;
  const counts = new Counts();
  const cards: Record<string, Card> = {};
  const discovered = new Set<string>();
  // In the order the titles were reached.
  const earned = new Set<TitleId>();
  const check = () => {
    for (const title of TITLES) {
      if (!earned.has(title.id) && reached(measure(title, counts, groups, daily))) earned.add(title.id);
    }
  };
  /** Counts the daily rounds of the days before this one. */
  const countDailiesBefore = (day: number) => {
    for (; nextDaily < dailyDays.length && dailyDays[nextDaily].day < day; nextDaily++) {
      daily = dailyDays[nextDaily].facts;
      check();
    }
  };
  for (const event of [...progress.events].sort(compareEvents)) {
    countDailiesBefore(event.day);
    const of = groups.ofCountry.get(event.countryId);
    const key = cardKey(event.countryId, event.facet);
    const before = cards[key];
    const after = applyEvent(before, event);
    cards[key] = after;
    if (!of) continue;
    let gained = false;
    if (!discovered.has(event.countryId) && (event.kind === "legacy" || event.correct)) {
      discovered.add(event.countryId);
      Counts.add(counts.discovered, of, 1);
      gained = true;
    }
    const was = isMastered(before);
    const is = isMastered(after);
    if (was !== is) {
      const other = FACETS.filter((f) => f !== event.facet).every((f) => isMastered(cards[cardKey(event.countryId, f)]));
      Counts.add(counts.mastered[event.facet], of, is ? 1 : -1);
      if (other) Counts.add(counts.both, of, is ? 1 : -1);
      gained ||= is;
    }
    if (gained) check();
  }
  countDailiesBefore(Infinity);
  const order = new Map([...earned].map((id, i) => [id, i]));
  return TITLES.map((title) => {
    const { have, need } = measure(title, counts, groups, daily);
    const isEarned = earned.has(title.id);
    return { title, earned: isEarned, have: isEarned ? need : Math.min(have, need), need, order: order.get(title.id) ?? null };
  });
}

/** The last titles earned, in the order they were reached. */
export function latestTitles(states: readonly TitleState[], count: number): TitleState[] {
  return states
    .filter((s) => s.order !== null)
    .sort((a, b) => a.order! - b.order!)
    .slice(-count);
}

/** The titles still to earn that are furthest along, closest first; ties keep the order of the list. */
export function nearestTitles(states: readonly TitleState[], count: number): TitleState[] {
  const progress = (s: TitleState) => (s.need ? s.have / s.need : 0);
  return states
    .filter((s) => !s.earned)
    .sort((a, b) => progress(b) - progress(a) || a.need - b.need)
    .slice(0, count);
}
