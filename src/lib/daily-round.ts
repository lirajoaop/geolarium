"use client";

import { useEffect, useRef, useState } from "react";
import { RESULT_ROUTE, type Content, type PlayableMode } from "@/content";
import { challengeNumber, dailyCountryId } from "@/engine/daily";
import { boxStep, dailyEventId } from "@/engine/events";
import { cardKey, MODE_FACET, saveDailyRound } from "@/engine/progress";
import { GUESS_LIMIT, takeHint } from "@/engine/overtime";
import { addGuess, giveUp, isUntouched, newRound, type Round } from "@/engine/round";
import {
  adoptServerRound,
  applyGiveUp,
  applyHintFacts,
  applyReply,
  HIDDEN_TARGET,
  isPartial,
  roundFromState,
  type ServerState,
} from "@/engine/server-round";
import { encodeResult } from "@/engine/result-code";
import { shareGrid, shareLevels, shareScore } from "@/engine/share";
import type { Locale } from "@/engine/types";
import type { GuessResult } from "@/modes/board";
import { useAccount, watchAccount } from "./account";
import { DailyApiError, dailyApi, isOver, keepWarm, SERVER_DAILY, warmUp } from "./daily-api";
import { roundKm } from "./clues";
import { countryIds } from "./game-data";
import { moveLine } from "./move-line";
import { readUntilDone } from "./read-retry";
import { readProgress, updateProgress, useProgress } from "./store";
import { currentDay, useToday } from "./today";

const NONE: readonly string[] = [];

/**
 * The day of a daily mode's round. It turns over at midnight only while the
 * round is untouched; a round already begun keeps its day, so it can be
 * finished after midnight.
 */
function useRoundDay(mode: PlayableMode): number {
  const today = useToday();
  const progress = useProgress();
  const [day, setDay] = useState(today);
  const round = progress?.daily[mode][day];
  if (day !== today && (!round || isUntouched(round))) setDay(today);
  return day;
}

/**
 * Today's round of a daily mode, saved on every move. A round begun before
 * midnight can still be finished after it (`useRoundDay`). Past the
 * mode's guess limit the round goes on in overtime. With a daily server the
 * answer lives there (`useServerDailyRound`); without one the browser derives
 * it itself, as before.
 */
function useLocalDailyRound(mode: PlayableMode) {
  const limit = GUESS_LIMIT[mode];
  const day = useRoundDay(mode);
  const target = dailyCountryId(countryIds, mode, day);
  const progress = useProgress();
  const round = progress?.daily[mode][day] ?? newRound(target);

  /** Plays a guess; returns the error key, if any. */
  function guess(id: string): GuessResult {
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

  const flagUrl = undefined as string | undefined;
  return { day, round, limit, card, step, flagUrl, serverChecked: false, sending: NONE, onTyping: undefined, guess, surrender, hint };
}

/** The failure of a daily server call, as the board reports it. */
function failure(error: unknown): GuessResult {
  const code = error instanceof DailyApiError ? error.code : "offline";
  if (code === "repeated" || code === "finished" || code === "closed" || code === "unauthorized") return code;
  return "offline";
}

/**
 * Today's round when the daily server keeps the answer. Every guess, hint and
 * surrender goes to the server, which answers with clues; the round is saved
 * here as clues, and learns its target only when it ends. A signed-in player's
 * round is also kept by the server, so another device picks it up.
 */
function useServerDailyRound(mode: PlayableMode) {
  const limit = GUESS_LIMIT[mode];
  const day = useRoundDay(mode);
  const progress = useProgress();
  const account = useAccount();
  /** Who is signed in: another tab may change the account without signing out. */
  const player = account.status === "signed-in" ? account.email : null;
  const signedIn = player !== null;
  const round = progress?.daily[mode][day] ?? newRound(HIDDEN_TARGET);
  const roundKey = `${player} ${mode} ${day}`;
  /** The key of the round last read from the server; dropped when it changes, and when Next.js hides the page. */
  const [checkedKey, setCheckedKey] = useState<string | null>(null);
  /** Guesses on their way to the server, in order. */
  const [sending, setSending] = useState(NONE);
  /** The same guesses, for a second tap that comes before the next render. */
  const onTheWay = useRef(new Set<string>());
  const [line] = useState(() => moveLine<GuessResult>());

  // The first move after a pause finds the connection open.
  const playing = progress !== null && round.status === "playing";
  useEffect(() => (playing ? keepWarm() : undefined), [playing]);

  /** Applies a change to the round as it is when the server answers, not when the request left. */
  function change(next: (round: Round) => Round) {
    updateProgress((p) => {
      const now = p.daily[mode][day] ?? newRound(HIDDEN_TARGET);
      return saveDailyRound(p, mode, day, next(now), Date.now());
    });
  }

  /** Brings in the round the server holds; rejects when it could not be read. An answer from before a guess made here is asked for again. */
  async function pull(isCancelled = () => false) {
    const played = () => readProgress().daily[mode][day]?.guesses.length;
    let before: number | undefined;
    let state: ServerState;
    do {
      before = played();
      state = await dailyApi.state(mode, day);
    } while (played() !== before && !isCancelled());
    const server = roundFromState(state);
    if (server && !isCancelled()) change((now) => adoptServerRound(now, server, isPartial(state)));
  }

  /**
   * True when the server's round is ahead of this one and was brought in: it
   * ended on another device, or took a guess whose answer never got here.
   */
  async function caughtUp(error: unknown): Promise<boolean> {
    if (!signedIn || !(error instanceof DailyApiError)) return false;
    if (error.code !== "finished" && error.code !== "repeated") return false;
    return pull().then(
      () => true,
      () => false,
    );
  }

  // Picks up the round another device (or an earlier visit) left on the server, trying until it is read or its day is over.
  useEffect(() => {
    if (player === null) return;
    let cancelled = false;
    const stop = readUntilDone(async () => {
      const local = readProgress().daily[mode][day];
      if (local && local.status !== "playing") return;
      try {
        await pull(() => cancelled);
      } catch (error) {
        if (isOver(error, day, currentDay())) return;
        throw error;
      }
      if (!cancelled) setCheckedKey(roundKey);
    });
    return () => {
      cancelled = true;
      stop();
      setCheckedKey(null);
    };
    // `pull` and `roundKey` depend on nothing but these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, mode, day]);

  /** Makes a move once those before it are answered. One that fails takes those waiting behind it along. */
  function inTurn(move: () => Promise<GuessResult>): Promise<GuessResult> {
    const accountChanged = watchAccount();
    return line(
      async () => (signedIn && accountChanged() ? "offline" : move()),
      (result) => result !== null && result !== "repeated" && result !== "finished",
    );
  }

  async function guess(id: string): Promise<GuessResult> {
    if (onTheWay.current.has(id)) return "repeated";
    onTheWay.current.add(id);
    setSending((ids) => [...ids, id]);
    try {
      return await inTurn(() => sendGuess(id));
    } finally {
      onTheWay.current.delete(id);
      setSending((ids) => ids.filter((other) => other !== id));
    }
  }

  async function sendGuess(id: string): Promise<GuessResult> {
    const now = readProgress().daily[mode][day] ?? newRound(HIDDEN_TARGET);
    if (now.status !== "playing") return "finished";
    if (now.guesses.includes(id)) return "repeated";
    try {
      const reply = await dailyApi.guess(mode, day, id, now.guesses.length);
      change((r) => applyReply(r, reply));
      return null;
    } catch (error) {
      return failed(error);
    }
  }

  /** Giving up and hints share their failure: the round stays in play, the board says why. */
  async function failed(error: unknown): Promise<GuessResult> {
    return (await caughtUp(error)) ? null : failure(error);
  }

  async function sendSurrender(): Promise<GuessResult> {
    const now = readProgress().daily[mode][day] ?? newRound(HIDDEN_TARGET);
    // A guess made before it may have ended the round.
    if (now.status !== "playing") return "finished";
    try {
      const { target } = await dailyApi.giveUp(mode, day, now.guesses.length);
      change((r) => applyGiveUp(r, target));
      return null;
    } catch (error) {
      return failed(error);
    }
  }

  async function sendHint(): Promise<GuessResult> {
    const now = readProgress().daily[mode][day] ?? newRound(HIDDEN_TARGET);
    if (now.status !== "playing") return "finished";
    try {
      const facts = await dailyApi.hint(mode, day, now.hints + 1, now.guesses.length);
      change((r) => applyHintFacts(r, facts));
      return null;
    } catch (error) {
      return failed(error);
    }
  }

  const known = round.target !== HIDDEN_TARGET;
  const card = known ? progress?.cards[cardKey(round.target, MODE_FACET[mode])] : undefined;
  const step = progress && known ? boxStep(progress.events, round.target, MODE_FACET[mode], dailyEventId(mode, day)) : null;

  const flagUrl = dailyApi.flagUrl(day) as string | undefined;
  const serverChecked = checkedKey === roundKey;
  return {
    day,
    round,
    limit,
    card,
    step,
    flagUrl,
    serverChecked,
    // One already in the round leaves this list a moment later.
    sending: sending.some((id) => round.guesses.includes(id)) ? sending.filter((id) => !round.guesses.includes(id)) : sending,
    onTyping: () => warmUp(),
    guess,
    surrender: () => inTurn(sendSurrender),
    hint: () => inTurn(sendHint),
  };
}

/** Today's round of a daily mode: kept by the daily server when one is configured, else by the browser. */
export const useDailyRound = SERVER_DAILY ? useServerDailyRound : useLocalDailyRound;

export function buildShareText(t: Content, mode: PlayableMode, day: number, round: ReturnType<typeof newRound>, url: string) {
  const limit = GUESS_LIMIT[mode];
  return [
    `Geolarium #${challengeNumber(day)} · ${t.modes[mode].name} ${shareScore(round, limit)}`,
    shareGrid(round, roundKm(round), limit),
    url,
  ].join("\n");
}

/** Link to the shared result page of a finished round; its preview image shows the squares. */
export function shareUrl(locale: Locale, mode: PlayableMode, day: number, round: ReturnType<typeof newRound>) {
  const code = encodeResult({
    mode,
    number: challengeNumber(day),
    won: round.status === "won",
    levels: shareLevels(round, roundKm(round)),
  });
  return `${window.location.origin}${RESULT_ROUTE[locale]}/${code}`;
}
