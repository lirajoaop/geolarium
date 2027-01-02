import { applyEvent, cardKey, compareEvents, dailyEventId } from "./events";
import { isMastered, type Card } from "./leitner";
import { climbsByDay, isDayOver, rightAnswers, type PathDays } from "./path-days";
import type { Progress } from "./progress";
import { GUESS_MODES } from "./streak";
import { FACETS, type Country, type DailyMode, type Facet } from "./types";

/**
 * Titles the player unlocks. A ladder per continent and for the whole world
 * (Traveller: every country discovered; Connoisseur: one category mastered in
 * every country; Cartographer: both), plus milestones. Derived from the event
 * log, the daily rounds and the daily climbs; once reached, a title stays, even
 * if a card later drops back from mastered.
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

/** A daily round won, under the id of the event it leaves in the log, or a daily climb, which leaves none. */
type DailyFeat = {
  id: string;
  day: number;
  win?: { mode: DailyMode; guesses: number };
  /** The countries a climb got right, and whether it was finished. */
  climb?: { found: string[]; over: boolean };
};

/** Every daily round won and climb begun, oldest first. */
function dailyFeats(progress: Progress, climbs: PathDays): DailyFeat[] {
  const wins = GUESS_MODES.flatMap((mode) =>
    Object.entries(progress.daily[mode])
      .filter(([, round]) => round.status === "won")
      .map(([day, round]): DailyFeat => ({ id: dailyEventId(mode, Number(day)), day: Number(day), win: { mode, guesses: round.guesses.length } })),
  );
  const begun = climbsByDay(climbs).map(
    ({ day, climb }): DailyFeat => ({ id: `climb:${day}`, day, climb: { found: rightAnswers(climb), over: isDayOver(climb) } }),
  );
  return [...wins, ...begun].sort((a, b) => a.day - b.day);
}

/** Running counts of the daily feats, added from the oldest day on. */
class DailyCounts {
  bestStreak = 0;
  bullseyes = 0;
  flagFirsts = 0;
  private run = 0;
  private lastDay = -Infinity;

  add({ day, win, climb }: DailyFeat) {
    if (climb && !climb.over) return;
    if (day !== this.lastDay) this.run = day === this.lastDay + 1 ? this.run + 1 : 1;
    this.lastDay = day;
    this.bestStreak = Math.max(this.bestStreak, this.run);
    if (win?.mode === "hotcold" && win.guesses <= MILESTONE_NEED.bullseyeGuesses) this.bullseyes++;
    if (win?.mode === "flag" && win.guesses === 1) this.flagFirsts++;
  }
}

/** How far a title is, given the counts so far. */
function measure(title: Title, counts: Counts, groups: Groups, daily: DailyCounts): { have: number; need: number } {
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
 * A daily win counts at its event, or at the end of its day if the log lacks it,
 * as it does every climb, whose right answers discover their countries then.
 */
export function titleStates(
  progress: Progress,
  climbs: PathDays,
  countries: readonly Country[],
  isSmall: (country: Country) => boolean,
): TitleState[] {
  const groups = groupsOf(countries, isSmall);
  const daily = new DailyCounts();
  const uncounted = new Map(dailyFeats(progress, climbs).map((feat) => [feat.id, feat]));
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
  /** False when the country was already discovered, or is not in the data. */
  const discover = (countryId: string): boolean => {
    const of = groups.ofCountry.get(countryId);
    if (!of || discovered.has(countryId)) return false;
    discovered.add(countryId);
    Counts.add(counts.discovered, of, 1);
    return true;
  };
  const countFeat = (feat: DailyFeat) => {
    uncounted.delete(feat.id);
    for (const countryId of feat.climb?.found ?? []) if (discover(countryId)) check();
    daily.add(feat);
  };
  /** Counts what is left of the days before this one. */
  const countFeatsBefore = (day: number) => {
    for (const feat of uncounted.values()) {
      if (feat.day >= day) break;
      countFeat(feat);
      check();
    }
  };
  for (const event of [...progress.events].sort(compareEvents)) {
    countFeatsBefore(event.day);
    const of = groups.ofCountry.get(event.countryId);
    const key = cardKey(event.countryId, event.facet);
    const before = cards[key];
    const after = applyEvent(before, event);
    cards[key] = after;
    if (!of) continue;
    let gained = false;
    const feat = uncounted.get(event.id);
    if (feat?.day === event.day) {
      countFeat(feat);
      gained = true;
    }
    if ((event.kind === "legacy" || event.correct) && discover(event.countryId)) gained = true;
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
  countFeatsBefore(Infinity);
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
