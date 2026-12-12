"use client";

import { useState } from "react";
import { RESULT_ROUTE, type Content, type PlayableMode } from "@/content";
import { challengeNumber, dailyCountryId, dateKey, dayIndex } from "@/engine/daily";
import { boxStep, dailyEventId } from "@/engine/events";
import { cardKey, MODE_FACET, saveDailyRound } from "@/engine/progress";
import { GUESS_LIMIT, takeHint } from "@/engine/overtime";
import { addGuess, giveUp, newRound } from "@/engine/round";
import { encodeResult } from "@/engine/result-code";
import { shareGrid, shareLevels, shareScore } from "@/engine/share";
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
 * so a round started before midnight can still be finished after it. Past the
 * mode's guess limit the round goes on in overtime.
 */
export function useDailyRound(mode: PlayableMode) {
  const limit = GUESS_LIMIT[mode];
  const day = useToday();
  const target = dailyCountryId(countryIds, mode, day);
  const progress = useProgress();
  const round = progress?.daily[mode][day] ?? newRound(target);

  /** Plays a guess; returns the error key, if any. */
  function guess(id: string): "repeated" | "finished" | null {
    const result = addGuess(round, id);
    if ("error" in result) return result.error;
    updateProgress((p) => saveDailyRound(p, mode, day, result.round, Date.now()));
    return null;
  }

  function surrender() {
    updateProgress((p) => saveDailyRound(p, mode, day, giveUp(round), Date.now()));
  }

  function hint() {
    updateProgress((p) => saveDailyRound(p, mode, day, takeHint(round, limit), Date.now()));
  }

  /** The Leitner card this mode trains for today's country, once the round has ended. */
  const card = progress?.cards[cardKey(target, MODE_FACET[mode])];

  /** The box move today's round made on that card. */
  const step = progress ? boxStep(progress.events, target, MODE_FACET[mode], dailyEventId(mode, day)) : null;

  return { day, round, limit, card, step, guess, surrender, hint };
}

export function buildShareText(t: Content, mode: PlayableMode, day: number, round: ReturnType<typeof newRound>, url: string) {
  const limit = GUESS_LIMIT[mode];
  return [
    `Geolarium #${challengeNumber(day)} · ${t.modes[mode].name} ${shareScore(round, limit)}`,
    shareGrid(round, km, limit),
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
