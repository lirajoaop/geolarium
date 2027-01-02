"use client";

import type { Content } from "@/content";
import type { Gender } from "@/engine/profile";
import { discoveryOrder } from "@/engine/discovery";
import type { PathDays } from "@/engine/path-days";
import type { Progress } from "@/engine/progress";
import { deriveXp, levelOf, type Level } from "@/engine/progression";
import { titleStates, type Title, type TitleState } from "@/engine/titles";
import { countries, countryById, needsDot } from "./game-data";
import { usePathDays } from "./path-store";
import { useProgress } from "./store";

/** XP, level, titles and countries discovered, oldest first, of whoever plays here, the same for every component that asks. */
export type Standing = { xp: number; level: Level; titles: TitleState[]; discovered: readonly string[] };

/** By progress and by the climbs of the day, both replaced on every change. */
const cache = new WeakMap<Progress, WeakMap<PathDays["days"], Standing>>();

function standingOf(progress: Progress, climbs: PathDays): Standing {
  let byDays = cache.get(progress);
  if (!byDays) cache.set(progress, (byDays = new WeakMap()));
  let standing = byDays.get(climbs.days);
  if (!standing) {
    const xp = deriveXp(progress.events, climbs).total;
    // Small countries are the ones the atlas rings: the "small wonders" milestone counts them.
    standing = {
      xp,
      level: levelOf(xp),
      titles: titleStates(progress, climbs, countries, needsDot),
      discovered: discoveryOrder(progress.events, climbs, countryById),
    };
    byDays.set(climbs.days, standing);
  }
  return standing;
}

/** Null while rendering on the server and until both saves are read, so no title goes missing for a moment. */
export function useStanding(): Standing | null {
  const progress = useProgress();
  const climbs = usePathDays();
  return progress && climbs && standingOf(progress, climbs);
}

/** A title's name, e.g. "Conhecedora da Europa" or "Flag Eye". */
export function titleName(t: Content, title: Title, gender: Gender): string {
  if (title.kind === "milestone") return t.titles.milestones[title.milestone][0];
  return `${t.titles.rungs[title.rung][gender]} ${t.titles.scopes[title.scope]}`;
}

/** What a title asks for. */
export function titleGoal(t: Content, title: Title): string {
  if (title.kind === "milestone") return t.titles.milestones[title.milestone][1];
  const scope = t.titles.scopes[title.scope];
  // In a sentence the world takes no capital: "todos os países do mundo".
  const place = title.scope === "world" ? scope.toLowerCase() : scope;
  return t.titles.ladder(title.rung, place);
}
