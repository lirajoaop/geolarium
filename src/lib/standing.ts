import type { Content } from "@/content";
import type { Gender } from "@/engine/profile";
import type { Progress } from "@/engine/progress";
import { deriveXp, levelOf, type Level } from "@/engine/progression";
import { titleStates, type Title, type TitleState } from "@/engine/titles";
import { countries, needsDot } from "./game-data";

/** XP, level and titles of a saved progress, the same for every component that asks. */
export type Standing = { xp: number; level: Level; titles: TitleState[] };

const cache = new WeakMap<Progress, Standing>();

export function standingOf(progress: Progress): Standing {
  let standing = cache.get(progress);
  if (!standing) {
    const xp = deriveXp(progress.events).total;
    // Small countries are the ones the atlas rings: the "small wonders" milestone counts them.
    standing = { xp, level: levelOf(xp), titles: titleStates(progress, countries, needsDot) };
    cache.set(progress, standing);
  }
  return standing;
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
