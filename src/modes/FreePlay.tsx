"use client";

import { use } from "react";
import { browser } from "react-dom";
import { CONTENT, reviewWhen, ROUTES } from "@/content";
import { FREE_MODES } from "@/engine/free-play";
import { wrongGuesses } from "@/engine/round";
import { roundScore } from "@/engine/scoring";
import type { Locale } from "@/engine/types";
import { useFreeRound } from "@/lib/free-round";
import { ResultPanel } from "@/ui/ResultPanel";
import { FlagBoard } from "./Flag";
import { HotColdBoard } from "./HotCold";

/** Endless Hot/Cold or Flag rounds on random countries, off the streak and the ranking. */
export default function FreePlay({ locale }: { locale: Locale }) {
  use(browser("Free play draws random countries and keeps its session in this browser."));
  const t = CONTENT[locale];
  const { session, today, limit, card, guess, surrender, hint, next } = useFreeRound();
  const { mode, round } = session;

  const board = {
    locale,
    round,
    limit,
    onGuess: guess,
    onHint: hint,
    onGiveUp: surrender,
    result: (
      <ResultPanel
        round={round}
        limit={limit}
        score={roundScore(wrongGuesses(round), round.hints)}
        play={{
          kind: "free",
          onNext: () => next(),
          nextLabel: t.free.next,
          backHref: ROUTES[locale].practice,
          backLabel: t.free.back,
        }}
        practice={card && card.due > today ? { when: reviewWhen(t, card.due - today) } : undefined}
        t={t.result}
      />
    ),
  };

  return (
    <>
      <p className="mb-4 max-w-[40rem] text-muted">{t.free.intro}</p>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div role="group" aria-label={t.free.modesLabel} className="flex rounded-xl border-[1.5px] border-line-strong p-1">
          {FREE_MODES.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={m === mode}
              onClick={() => m !== mode && next(m)}
              className="min-h-11 cursor-pointer rounded-lg px-4 font-bold text-ink hover:bg-verdete-soft aria-pressed:bg-verdete aria-pressed:text-on-verdete"
            >
              {t.modes[m].name}
            </button>
          ))}
        </div>
        <p className="text-[0.9375rem] text-muted tabular-nums" aria-live="polite">
          {t.free.tally(session.won, session.played)}
        </p>
      </div>
      {/* A new key per round resets the input, the globe and the flag veil. */}
      {mode === "hotcold" ? (
        <HotColdBoard key={session.seed} {...board} />
      ) : (
        <FlagBoard key={session.seed} {...board} tileSeed={`free:${session.seed}`} />
      )}
    </>
  );
}
