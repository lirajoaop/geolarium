"use client";

import { use, useRef, useState } from "react";
import { browser } from "react-dom";
import { CONTENT, reviewWhen, ROUTES } from "@/content";
import { FREE_MODES } from "@/engine/free-play";
import { roundScore } from "@/engine/scoring";
import type { Locale } from "@/engine/types";
import { useFreeRound } from "@/lib/free-round";
import { useMomentAlign } from "@/lib/use-keyboard-room";
import { InfoTip } from "@/ui/InfoTip";
import { ResultPanel } from "@/ui/ResultPanel";
import { GLASS } from "@/ui/styles";
import { FlagBoard } from "./Flag";
import { HotColdBoard } from "./HotCold";

/**
 * On a phone on its side the modes go beside the page's title, so the field fits the screen. The width is
 * the room both need: an upright phone with the keyboard up is wider than tall too.
 */
const MODES_BESIDE = "max-split:landscape:min-[30rem]:-mt-15 max-split:landscape:min-[30rem]:mb-0 max-split:landscape:min-[30rem]:justify-end";
/** The globe is lower there too, but no lower than its zoom buttons. */
const LOW_GLOBE = "max-split:landscape:min-[30rem]:[--globe-cap:max(30dvh,6.5rem)]";

/** Endless Hot/Cold or Flag rounds on random countries, off the streak and the ranking. */
export default function FreePlay({ locale }: { locale: Locale }) {
  use(browser("Free play draws random countries and keeps its session in this browser."));
  const t = CONTENT[locale];
  const { session, today, limit, card, step, guess, surrender, hint, next } = useFreeRound();
  const { mode, round } = session;
  const tally = t.free.tally(session.won, session.played);

  // The next country starts back at the stage, wherever the player was reading the last result.
  const boardRef = useRef<HTMLDivElement>(null);
  const [moment, setMoment] = useState(0);
  useMomentAlign(boardRef, moment);

  const board = {
    locale,
    round,
    limit,
    onGuess: guess,
    onHint: hint,
    onGiveUp: surrender,
    result: (
      <ResultPanel
        locale={locale}
        round={round}
        limit={limit}
        score={roundScore(round, mode)}
        play={{
          kind: "free",
          onNext: () => {
            next();
            setMoment((m) => m + 1);
          },
          nextLabel: t.free.next,
          backHref: ROUTES[locale].practice,
          backLabel: t.free.back,
          tally,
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
      {/* On a phone the intro waits in a tip and the tally in the result, so the field fits the first screen. */}
      <p className="mb-4 max-w-[40rem] text-muted max-split:hidden">{t.free.intro}</p>
      <div className={`relative mb-3 flex items-center justify-between gap-2 split:mb-5 split:gap-4 ${MODES_BESIDE}`}>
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
        <InfoTip label={t.hotcold.about} text={`${t.free.intro} ${t[mode].intro}`} className="mr-1" />
        <p className="text-[0.9375rem] text-muted tabular-nums max-split:hidden" aria-live="polite">
          {tally}
        </p>
      </div>
      {/* A new key per round resets the input, the globe and the flag veil. */}
      <div ref={boardRef} className={`max-split:[--globe-cap:44dvh] ${round.status === "playing" && !round.hints ? LOW_GLOBE : ""}`}>
        {mode === "hotcold" ? (
          <HotColdBoard key={session.seed} {...board} />
        ) : (
          <FlagBoard key={session.seed} {...board} tileSeed={`free:${session.seed}`} />
        )}
      </div>
    </>
  );
}
