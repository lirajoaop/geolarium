"use client";

import dynamic from "next/dynamic";
import { use, useEffect, useMemo, useRef } from "react";
import { browser } from "react-dom";
import { CONTENT, reviewWhen, ROUTES } from "@/content";
import { rankGuesses } from "@/engine/hotcold";
import { inOvertime } from "@/engine/round";
import { roundScore } from "@/engine/scoring";
import type { Locale } from "@/engine/types";
import { HEAT_GRADIENT, heatColor } from "@/globe/palette";
import { buildShareText, shareUrl, useDailyRound } from "@/lib/daily-round";
import { useKeyboardRoom } from "@/lib/use-keyboard-room";
import { countryByNumeric, getCountry, km, lngLat, needsDot, zoomToFit } from "@/lib/game-data";
import { CountryCard } from "@/ui/CountryCard";
import { GuessInput } from "@/ui/GuessInput";
import { GuessRow } from "@/ui/GuessRow";
import { OvertimePanel } from "@/ui/OvertimePanel";
import { ResultPanel } from "@/ui/ResultPanel";
import type { GlobeDot } from "@/globe/Globe";
import type { BoardProps } from "./board";

const Globe = dynamic(() => import("@/globe/Globe"), {
  ssr: false,
  loading: () => (
    <div className="relative mx-auto aspect-square w-full max-w-[70dvh] max-h-[70dvh] rounded-full bg-ocean pointer-coarse:max-h-[48dvh]" />
  ),
});

const TARGET_COLOR = "var(--verdete)";
const MAX_REVEAL_ZOOM = 5;
/** Gap kept above the globe when it is scrolled to the top for the keyboard, in CSS pixels. */
const KEYBOARD_MARGIN = 8;

/** Today's Hot/Cold challenge. */
export default function HotCold({ locale }: { locale: Locale }) {
  use(browser("The daily round lives in localStorage and depends on today's date."));
  const t = CONTENT[locale];
  const { day, round, limit, card, guess, surrender, hint } = useDailyRound("hotcold");
  return (
    <HotColdBoard
      locale={locale}
      round={round}
      limit={limit}
      onGuess={guess}
      onHint={hint}
      onGiveUp={surrender}
      result={
        <ResultPanel
          round={round}
          limit={limit}
          score={roundScore(round, "hotcold")}
          play={{
            kind: "daily",
            shareText: buildShareText(t, "hotcold", day, round, shareUrl(locale, "hotcold", day, round)),
            lobbyHref: ROUTES[locale].lobby,
          }}
          practice={card && card.due > day ? { when: reviewWhen(t, card.due - day), href: ROUTES[locale].practice } : undefined}
          t={t.result}
        />
      }
    />
  );
}

/** One Hot/Cold round: the globe of guesses coloured by distance, the input and the ranked list. */
export function HotColdBoard({ locale, round, limit, onGuess, onHint, onGiveUp, result }: BoardProps) {
  const t = CONTENT[locale];
  const overtime = inOvertime(round, limit);
  const used = round.guesses.length;
  const finished = round.status !== "playing";
  const ranked = rankGuesses(round.guesses, round.target, km);
  const nf = new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en");

  const { fills, dots, focus } = useMemo(() => {
    const fills = new Map<string, string>();
    const dots: GlobeDot[] = [];
    const shown = finished && !round.guesses.includes(round.target) ? [...round.guesses, round.target] : round.guesses;
    for (const id of shown) {
      const country = getCountry(id);
      const color = id === round.target ? TARGET_COLOR : heatColor(rankGuesses([id], round.target, km)[0].heat);
      fills.set(country.numeric, color);
      if (needsDot(country)) dots.push({ lnglat: lngLat(country), color, numeric: country.numeric });
    }
    const last = finished ? round.target : round.guesses.at(-1);
    const focusCountry = last ? getCountry(last) : null;
    return {
      fills,
      dots,
      focus: focusCountry
        ? {
            lnglat: lngLat(focusCountry),
            // At the end, zoom so even a small answer is plain to see.
            zoom: finished ? zoomToFit(focusCountry, MAX_REVEAL_ZOOM) : undefined,
          }
        : null,
    };
  }, [round, finished]);

  const target = getCountry(round.target);

  // On a phone the keyboard covers half the screen: shrink the globe so it still shows above the field.
  const boardRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const keyboard = useKeyboardRoom(boardRef);
  const keyboardUp = keyboard !== null;
  // Glide to the globe once, as the keyboard comes up; the globe shrinks in CSS meanwhile.
  useEffect(() => {
    const stage = stageRef.current;
    if (!keyboardUp || !stage) return;
    const top = stage.getBoundingClientRect().top + window.scrollY - KEYBOARD_MARGIN;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top, behavior: still ? "instant" : "smooth" });
  }, [keyboardUp]);

  return (
    <div
      ref={boardRef}
      className="hotcold grid grid-cols-1 gap-5 split:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] split:items-start"
      data-keyboard={keyboard ? "" : undefined}
      style={
        keyboard
          ? ({ "--keyboard-visible": `${keyboard.visible}px`, "--keyboard-covered": `${keyboard.covered}px` } as React.CSSProperties)
          : undefined
      }
    >
      <div ref={stageRef} className="hotcold-stage split:sticky split:top-4">
        <Globe
          fills={fills}
          dots={dots}
          focus={focus}
          label={t.hotcold.globeLabel(round.guesses.length)}
          nameOf={(numeric) => countryByNumeric.get(numeric)?.name[locale] ?? null}
          zoomInLabel={t.globe.zoomIn}
          zoomOutLabel={t.globe.zoomOut}
        />
        <div className="mt-2 flex items-center gap-2 text-[0.8125rem] text-muted" aria-hidden="true">
          <span>{t.hotcold.legendCold}</span>
          <span className="h-2 flex-1 rounded-full" style={{ background: HEAT_GRADIENT }} />
          <span>{t.hotcold.legendHot}</span>
        </div>
        <p className="mt-2 text-center text-[0.8125rem] text-muted pointer-coarse:hidden">{t.globe.hint}</p>
      </div>

      <div>
        {finished ? (
          <>
            {result}
            <CountryCard country={target} locale={locale} t={t} />
          </>
        ) : (
          <>
            <p className="hotcold-intro mb-3 text-muted">{t.hotcold.intro}</p>
            <GuessInput
              locale={locale}
              t={t.guess}
              onGuess={(country) => (onGuess(country.id) === "repeated" ? t.guess.repeated : null)}
            />
            {overtime && (
              <OvertimePanel
                round={round}
                limit={limit}
                target={target}
                locale={locale}
                t={t.overtime}
                giveUpLabel={t.hotcold.giveUp}
                onHint={onHint}
                onGiveUp={onGiveUp}
              />
            )}
          </>
        )}

        {ranked.length === 0 ? (
          <p className="mt-4 text-muted">{t.hotcold.empty}</p>
        ) : (
          <section aria-labelledby="guesses-title">
            <h2 id="guesses-title" className="mt-3 mb-2 text-[0.9375rem] font-bold text-muted">
              {t.hotcold.closest} ·{" "}
              {used <= limit ? t.overtime.used(used, limit) : `${t.overtime.used(limit, limit)} +${used - limit}`}
            </h2>
            <ol className="grid gap-1.5">
              {ranked.map((g) => {
                const isTarget = g.id === round.target;
                return (
                  <GuessRow
                    key={g.id}
                    isTarget={isTarget}
                    color={isTarget ? TARGET_COLOR : heatColor(g.heat)}
                    name={getCountry(g.id).name[locale]}
                    detail={isTarget ? "✓" : g.km === 0 ? t.hotcold.neighbour : t.hotcold.km(nf.format(g.km))}
                  />
                );
              })}
            </ol>
          </section>
        )}

        {!finished && !overtime && used > 0 && (
          <button type="button" className="button-quiet mt-4 w-full" onClick={onGiveUp}>
            {t.hotcold.giveUp}
          </button>
        )}
      </div>
    </div>
  );
}
