"use client";

import { useEffect, useMemo, useState } from "react";
import rarity from "@/data/rarity.json";
import { dailyPrompts } from "@/engine/path-daily";
import { answerPathDay, flyPathDay, restorePathDay, withoutPathDay } from "@/engine/path-days";
import { answerPath, flyPath, newPathSave, restorePathRound, type PathSave } from "@/engine/path-save";
import { adoptServerDay, type ServerClimb } from "@/engine/path-sync";
import { buildPrompts, drawPrompts, newPathRound, type PathRound, type Prompt } from "@/engine/prompts";
import { isSignedIn, useAccount } from "./account";
import { followClimb } from "./climb-server";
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
};

/** The questions of a server's climb, or null when this version of the game can't play it. */
function questionsOf({ prompts, answers, bands }: ServerClimb): Prompt[] | null {
  return restorePathDay({ prompts, answers, bands, flown: answers.length }, promptById, known)?.prompts ?? null;
}

/**
 * A signed-in player's climb of a day, kept in step with the daily server (`followClimb`).
 * Gives the questions the server has for the day, null until it is heard.
 */
function useServerClimb(day: number): Prompt[] | null {
  const account = useAccount();
  /** Another tab may change the account without signing out. */
  const player = account.status === "signed-in" ? account.email : null;
  const key = `${player} ${day}`;
  const [heard, setHeard] = useState<{ key: string; asked: Prompt[] } | null>(null);

  useEffect(() => {
    if (!SERVER_DAILY || player === null) return;
    return followClimb(day, (server) => {
      const asked = questionsOf(server);
      if (!asked) return false;
      setHeard((last) => (last?.key === key ? last : { key, asked }));
      updatePathDays((now) => adoptServerDay(now, day, server));
      return true;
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
    // A save that can't be played on gives way to the day begun again.
    answer: (id) => updatePathDays((now) => answerPathDay(saved && !restored ? withoutPathDay(now, day) : now, day, round, id, !isSignedIn())),
    fly: () => updatePathDays((now) => flyPathDay(now, day)),
    serverChecked: asked !== null,
  };
}
