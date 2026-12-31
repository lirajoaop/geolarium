"use client";

import { useEffect, useMemo } from "react";
import rarity from "@/data/rarity.json";
import { dailyPrompts } from "@/engine/path-daily";
import { answerPathDay, flyPathDay, restorePathDay, withoutPathDay } from "@/engine/path-days";
import { answerPath, flyPath, newPathSave, restorePathRound, type PathSave } from "@/engine/path-save";
import { buildPrompts, drawPrompts, newPathRound, type PathRound } from "@/engine/prompts";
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
};

/** The climb of the day, saved from its first answer on. One begun before midnight can be finished after it. */
export function useDailyPath(): DailyPath {
  const days = usePathDays()?.days;
  const [day, toToday] = useHeldDay((day) => days?.[day] !== undefined);
  const saved = days?.[day];
  const restored = useMemo(() => (saved ? restorePathDay(saved, promptById, known) : null), [saved]);
  const fresh = useMemo(() => newPathRound(dailyPrompts(prompts, day)), [day]);
  const round = restored ?? fresh;
  return {
    day,
    toToday,
    round,
    flown: restored && saved ? saved.flown : 0,
    // A save that can't be played on gives way to the day begun again.
    answer: (id) => updatePathDays((now) => answerPathDay(saved && !restored ? withoutPathDay(now, day) : now, day, round, id)),
    fly: () => updatePathDays((now) => flyPathDay(now, day)),
  };
}
