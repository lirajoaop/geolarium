"use client";

import { useState } from "react";
import { RESULT_ROUTE, type Content, type PlayableMode } from "@/content";
import { challengeNumber, dailyCountryId, dateKey, dayIndex } from "@/engine/daily";
import { cardKey, MODE_FACET, saveDailyRound } from "@/engine/progress";
import { addGuess, giveUp, newRound } from "@/engine/round";
import { encodeResult } from "@/engine/result-code";
import { shareGrid, shareLevels } from "@/engine/share";
import type { Locale } from "@/engine/types";
import { countryIds, km } from "./game-data";
import { updateProgress, useProgress } from "./store";

/** Today's daily index, fixed for as long as the component stays mounted. */
export function useToday(): number {
  const [day] = useState(() => dayIndex(dateKey(new Date())));
  return day;
}

/**
 * Today's round of a daily mode, saved on every move. The day is read once,
 * so a round started before midnight can still be finished after it.
 */
export function useDailyRound(mode: PlayableMode, maxGuesses = Infinity) {
  const day = useToday();
  const target = dailyCountryId(countryIds, mode, day);
  const progress = useProgress();
  const round = progress?.daily[mode][day] ?? newRound(target);

  /** Plays a guess; returns the error key, if any. */
  function guess(id: string): "repeated" | "finished" | null {
    const result = addGuess(round, id, maxGuesses);
    if ("error" in result) return result.error;
    updateProgress((p) => saveDailyRound(p, mode, day, result.round));
    return null;
  }

  function surrender() {
    updateProgress((p) => saveDailyRound(p, mode, day, giveUp(round)));
  }

  /** The Leitner card this mode trains for today's country, once the round has ended. */
  const card = progress?.cards[cardKey(target, MODE_FACET[mode])];

  return { day, round, card, guess, surrender };
}

export function buildShareText(t: Content, mode: PlayableMode, day: number, round: ReturnType<typeof newRound>, url: string) {
  const outcome = round.status === "won" ? `${round.guesses.length}` : "X";
  const limit = mode === "flag" ? "/6" : "";
  return [
    `Geolarium #${challengeNumber(day)} · ${t.modes[mode].name} ${outcome}${limit}`,
    shareGrid(round, km),
    url,
  ].join("\n");
}

/** Link to the shared result page of a finished round; its preview image shows the squares. */
export function shareUrl(locale: Locale, mode: PlayableMode, day: number, round: ReturnType<typeof newRound>) {
  const code = encodeResult({
    mode,
    number: challengeNumber(day),
    won: round.status === "won",
    levels: shareLevels(round, km),
  });
  return `${window.location.origin}${RESULT_ROUTE[locale]}/${code}`;
}
