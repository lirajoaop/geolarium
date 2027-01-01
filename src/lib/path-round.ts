"use client";

import { useEffect, useMemo, useState } from "react";
import rarity from "@/data/rarity.json";
import { dailyPrompts } from "@/engine/path-daily";
import { answerPathDay, flyPathDay, restorePathDay, withoutPathDay, type PathDay } from "@/engine/path-days";
import { answerPath, flyPath, newPathSave, restorePathRound, type PathSave } from "@/engine/path-save";
import type { ServerClimb } from "@/engine/path-sync";
import { buildPrompts, drawPrompts, newPathRound, type PathRound, type Prompt } from "@/engine/prompts";
import { isSignedIn, useAccount } from "./account";
import { hearClimb } from "./climb-server";
import { SERVER_DAILY } from "./daily-api";
import { countries, countryIds } from "./game-data";
import { updatePathDays, usePathDays, usePathSave, writePathSave } from "./path-store";
import { useProgress } from "./store";
import { useHeldDay } from "./today";

const prompts = buildPrompts(countries, rarity);
const promptById = new Map(prompts.map((p) => [p.id, p]));
const known = new Set(countryIds);

/** What the screen needs of a round, daily or free. */
export type PathGame = {
  round: PathRound;
  /** Answers the balloon has already flown for. */
  flown: number;
  answer: (countryId: string) => void;
  /** The last result was seen: the balloon may fly. */
  fly: () => void;
};

/** The free round in play, or null for the moment it takes to draw one. */
export function useFreePath(): (PathGame & { again: () => void }) | null {
  const save = usePathSave();
  const owner = useProgress()?.sync?.owner;
  const round = useMemo(() => save && restorePathRound(save, promptById, known), [save]);

  const draw = (last: PathSave | null) => {
    const recent = last?.recent ?? [];
    writePathSave(newPathSave(drawPrompts(prompts, recent, Math.random), recent, owner));
  };

  useEffect(() => {
    if (!round) draw(save);
  });

  if (!save || !round) return null;
  return {
    round,
    flown: save.flown,
    answer: (id) => writePathSave(answerPath(save, id)),
    fly: () => writePathSave(flyPath(save)),
    again: () => draw(save),
  };
}

export type DailyPath = PathGame & {
  day: number;
  /** Goes to the climb of the new day, once this one is of a day gone by; null while it is today's. */
  toToday: (() => void) | null;
  /** Whether the server told a signed-in player that this climb is still to begin, or how it goes. */
  serverChecked: boolean;
  /** Loads the page again, when a newer version of the game went on with this climb; null when this one can play it. */
  update: (() => void) | null;
};

const RELOADED_KEY = "geolarium:climb-reloaded";
const questionsKey = (day: PathDay) => day.prompts.join();

/**
 * The climb this page was loaded again for, by its questions: the page is then as
 * new as it gets. Taken at once, as the older pages the Back button brings back
 * share the storage of the tab.
 */
const reloadedFor = takeReloaded();

function takeReloaded(): string | null {
  try {
    const key = sessionStorage.getItem(RELOADED_KEY);
    sessionStorage.removeItem(RELOADED_KEY);
    return key;
  } catch {
    return null;
  }
}

function reloadFor(day: PathDay) {
  try {
    sessionStorage.setItem(RELOADED_KEY, questionsKey(day));
  } catch {
    // Without it the notice may show once more.
  }
  window.location.reload();
}

/** The questions of a server's climb, or null when this version of the game can't play it. */
function questionsOf({ prompts, answers, bands }: ServerClimb): Prompt[] | null {
  return restorePathDay({ prompts, answers, bands, flown: answers.length }, promptById, known)?.prompts ?? null;
}

/**
 * The questions the daily server has for a day, null until a signed-in player hears them.
 * The player's climb there is brought in along (`climb-server.ts`), if this version of the game can play it.
 */
function useServerClimb(day: number): Prompt[] | null {
  const account = useAccount();
  /** Another tab may change the account without signing out. */
  const player = account.status === "signed-in" ? account.email : null;
  const key = `${player} ${day}`;
  const [heard, setHeard] = useState<{ key: string; asked: Prompt[] } | null>(null);

  useEffect(() => {
    if (!SERVER_DAILY || player === null) return;
    return hearClimb(day, (server) => {
      const asked = questionsOf(server);
      if (asked) setHeard((last) => (last?.key === key ? last : { key, asked }));
      return asked !== null;
    });
  }, [player, day, key]);

  return heard?.key === key ? heard.asked : null;
}

/**
 * The climb of the day, saved from its first answer on. One begun before
 * midnight can be finished after it. The browser draws the questions and
 * judges the answers, so the game never waits for the server.
 */
export function useDailyPath(): DailyPath {
  const days = usePathDays()?.days;
  const [day, toToday] = useHeldDay((day) => days?.[day] !== undefined);
  const saved = days?.[day];
  const restored = useMemo(() => (saved ? restorePathDay(saved, promptById, known) : null), [saved]);
  /** A save that can't be played on, from a version of the game newer than this tab. */
  const newer = useMemo(() => (saved && !restored && questionsKey(saved) !== reloadedFor ? saved : null), [saved, restored]);
  const drawn = useMemo(() => dailyPrompts(prompts, day), [day]);
  // The day keeps the questions it began with for everyone, even if a new version of the game draws others.
  const asked = useServerClimb(day);
  const questions = asked?.some((prompt, i) => prompt.id !== drawn[i].id) ? asked : drawn;
  const fresh = useMemo(() => newPathRound(questions), [questions]);
  const round = restored ?? fresh;
  return {
    day,
    toToday,
    round,
    flown: restored && saved ? saved.flown : 0,
    // A save that even the newest version can't play on gives way to the day begun again.
    answer: (id) => updatePathDays((now) => answerPathDay(saved && !restored ? withoutPathDay(now, day) : now, day, round, id, !isSignedIn())),
    fly: () => updatePathDays((now) => flyPathDay(now, day)),
    serverChecked: asked !== null,
    update: newer && (() => reloadFor(newer)),
  };
}
