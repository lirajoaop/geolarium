"use client";

import { use } from "react";
import { browser } from "react-dom";
import { CONTENT, reviewWhen, ROUTES } from "@/content";
import { FREE_MODES } from "@/engine/free-play";
import { roundScore } from "@/engine/scoring";
import type { Locale } from "@/engine/types";
import { useFreeRound } from "@/lib/free-round";
import { ResultPanel } from "@/ui/ResultPanel";
import { GLASS } from "@/ui/styles";
import { FlagBoard } from "./Flag";
import { HotColdBoard } from "./HotCold";

/** Endless Hot/Cold or Flag rounds on random countries, off the streak and the ranking. */
export default function FreePlay({ locale }: { locale: Locale }) {
  use(browser("Free play draws random countries and keeps its session in this browser."));
  const t = CONTENT[locale];
  const { session, today, limit, card, step, guess, surrender, hint, next } = useFreeRound();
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
        score={roundScore(round, mode)}
        play={{
          kind: "free",
          onNext: () => next(),
          nextLabel: t.free.next,
          backHref: ROUTES[locale].practice,
          backLabel: t.free.back,
        }}
        practice={card && card.due > today ? { when: reviewWhen(t, card.due - today) } : undefined}
        step={step}
        t={t.result}
        climb={t.climb}
      />
    ),
  };

  return (
    <>
      <p className="mb-4 max-w-[40rem] text-muted">{t.free.intro}</p>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div role="group" aria-label={t.free.modesLabel} className={`${GLASS} flex rounded-full! p-1`}>
          {FREE_MODES.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={m === mode}
              onClick={() => m !== mode && next(m)}
              className="min-h-11 cursor-pointer rounded-full px-4 font-semibold text-ink hover:bg-paper-deep aria-pressed:bg-act aria-pressed:text-on-act"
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
