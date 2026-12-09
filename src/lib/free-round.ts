"use client";

import { useEffect, useState } from "react";
import { nextFreeRound, parseFreeSession, saveFreeRound, updateFreeRound, type FreeMode, type FreeSession } from "@/engine/free-play";
import { takeHint, GUESS_LIMIT } from "@/engine/overtime";
import { cardKey, MODE_FACET } from "@/engine/progress";
import { addGuess, giveUp, type Round } from "@/engine/round";
import { useToday } from "./daily-round";
import { countryIds } from "./game-data";
import { updateProgress, useProgress } from "./store";

/** The free-play session of this tab, so a reload or a trip to the atlas doesn't lose the round. */
const KEY = "geolarium:free";

function load(today: number): FreeSession | null {
  try {
    return parseFreeSession(JSON.parse(sessionStorage.getItem(KEY) ?? "null"), countryIds, today);
  } catch {
    return null;
  }
}

function store(session: FreeSession) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    // Private mode or full storage: the session lasts as long as the page.
  }
}

/**
 * Endless free rounds on random countries. Each finished round reviews the
 * mode's card, like a daily round, without being saved as one.
 */
export function useFreeRound() {
  const today = useToday();
  const progress = useProgress();
  const [session, setSession] = useState<FreeSession>(
    () => load(today) ?? nextFreeRound(null, "hotcold", countryIds, today, Math.random),
  );
  const { mode, round } = session;
  const limit = GUESS_LIMIT[mode];

  useEffect(() => store(session), [session]);

  function play(next: Round) {
    if (next.status !== "playing" && round.status === "playing") {
      updateProgress((p) => saveFreeRound(p, mode, next, today));
    }
    setSession(updateFreeRound(session, next));
  }

  function guess(id: string): "repeated" | "finished" | null {
    const result = addGuess(round, id);
    if ("error" in result) return result.error;
    play(result.round);
    return null;
  }

  /** A new country, in the same mode or another one. */
  function next(nextMode: FreeMode = mode) {
    setSession(nextFreeRound(session, nextMode, countryIds, today, Math.random));
  }

  return {
    session,
    today,
    limit,
    /** The card this round trains, to say when the country comes back in practice. */
    card: progress?.cards[cardKey(round.target, MODE_FACET[mode])],
    guess,
    surrender: () => play(giveUp(round)),
    hint: () => setSession({ ...session, round: takeHint(round, limit) }),
    next,
  };
}
