"use client";

import { useEffect, useMemo } from "react";
import rarity from "@/data/rarity.json";
import { answerPath, flyPath, newPathSave, restorePathRound, type PathSave } from "@/engine/path-save";
import { buildPrompts, drawPrompts, type PathRound } from "@/engine/prompts";
import { countries, countryIds } from "./game-data";
import { usePathSave, writePathSave } from "./path-store";
import { useProgress } from "./store";

const prompts = buildPrompts(countries, rarity);
const promptById = new Map(prompts.map((p) => [p.id, p]));
const known = new Set(countryIds);

export type PathGame = {
  round: PathRound;
  /** Answers the balloon has already flown for. */
  flown: number;
  answer: (countryId: string) => void;
  /** The last result was seen: the balloon may fly. */
  fly: () => void;
  again: () => void;
};

/** The round in play, or null for the moment it takes to draw one. */
export function usePathRound(): PathGame | null {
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
