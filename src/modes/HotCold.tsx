"use client";

import dynamic from "next/dynamic";
import { use, useEffect, useMemo, useRef } from "react";
import { browser } from "react-dom";
import { CONTENT, reviewWhen, ROUTES } from "@/content";
import { balloonAltitude, latestTrend, rankGuesses, temperature } from "@/engine/hotcold";
import { heat } from "@/engine/distance";
import { heading } from "@/engine/geo";
import { inOvertime } from "@/engine/round";
import { roundScore } from "@/engine/scoring";
import type { Locale } from "@/engine/types";
import { HEAT_GRADIENT, heatColor } from "@/globe/palette";
import { buildShareText, shareUrl, useDailyRound } from "@/lib/daily-round";
import { useKeyboardRoom } from "@/lib/use-keyboard-room";
import { countryByNumeric, getCountry, km, lngLat, zoomToFit } from "@/lib/game-data";
import { CountryCard } from "@/ui/CountryCard";
import { GuessInput } from "@/ui/GuessInput";
import { GuessRow } from "@/ui/GuessRow";
import { HeadingArrow } from "@/ui/HeadingArrow";
import { OvertimePanel } from "@/ui/OvertimePanel";
import { ResultPanel } from "@/ui/ResultPanel";
import type { GlobeArrow, GlobeBalloon, GlobePin } from "@/globe/Globe";
import type { BoardProps } from "./board";

const Globe = dynamic(() => import("@/globe/Globe"), {
  ssr: false,
  // The empty sky of the horizon view, until the globe loads.
  loading: () => (
    <div className="globe" data-horizon="">
      <div className="globe-sky" />
    </div>
  ),
});

const TARGET_COLOR = "var(--verdete)";
const MAX_REVEAL_ZOOM = 5;
/** Where the balloon hangs over the answer it did not find. */
const REVEAL_ALTITUDE = 0.35;
const NO_DOTS: never[] = [];
/** Gap kept above the globe when it is scrolled to the top for the keyboard, in CSS pixels. */
const KEYBOARD_MARGIN = 8;
/** After the keyboard opens, when the browser's own scrolling and the globe's shrink are over, in ms. */
const SETTLE_MS = 600;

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
      introInTitle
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
export function HotColdBoard({ locale, round, limit, onGuess, onHint, onGiveUp, result, introInTitle }: BoardProps) {
  const t = CONTENT[locale];
  const overtime = inOvertime(round, limit);
  const used = round.guesses.length;
  const finished = round.status !== "playing";
  const ranked = rankGuesses(round.guesses, round.target, km);
  const nf = new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en");

  const target = getCountry(round.target);
  const won = round.status === "won";
  const lastId = finished ? round.target : round.guesses.at(-1);
  const lastColor = !lastId ? undefined : lastId === round.target ? TARGET_COLOR : heatColor(heat(km(lastId, round.target)));

  const { fills, pins, arrow, balloon, focus } = useMemo(() => {
    const fills = new Map<string, string>();
    const pins: GlobePin[] = [];
    const shown = finished && !round.guesses.includes(round.target) ? [...round.guesses, round.target] : round.guesses;
    const last = finished ? round.target : round.guesses.at(-1);
    for (const id of shown) {
      const country = getCountry(id);
      const isTarget = id === round.target;
      const d = km(id, round.target);
      const warmth = isTarget ? 1 : heat(d);
      const color = isTarget ? TARGET_COLOR : heatColor(warmth);
      fills.set(country.numeric, color);
      pins.push({
        lnglat: lngLat(country),
        color,
        numeric: country.numeric,
      });
    }
    const focusCountry = last ? getCountry(last) : null;

    const lastGuess = round.guesses.at(-1);
    const arrow: GlobeArrow | null =
      !finished && lastGuess && lastGuess !== round.target
        ? {
            from: lngLat(getCountry(lastGuess)),
            to: lngLat(target),
            color: heatColor(heat(km(lastGuess, round.target))),
          }
        : null;

    const balloon: GlobeBalloon = {
      altitude: !last
        ? 1
        : won || !finished
          ? balloonAltitude(last, round.target, km)
          : REVEAL_ALTITUDE,
      flame: lastGuess
        ? lastGuess === round.target
          ? TARGET_COLOR
          : heatColor(heat(km(lastGuess, round.target)))
        : heatColor(0),
      trend: finished && !won ? null : latestTrend(round.guesses, round.target, km),
    };

    return {
      fills,
      pins,
      arrow,
      balloon,
      focus: focusCountry
        ? {
            lnglat: lngLat(focusCountry),
            // At the end, zoom so even a small answer is plain to see.
            zoom: finished ? zoomToFit(focusCountry, MAX_REVEAL_ZOOM) : undefined,
          }
        : null,
    };
  }, [round, target, finished, won]);

  // On a phone the keyboard covers half the screen: shrink the globe so it still shows above the field.
  const boardRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const keyboard = useKeyboardRoom(boardRef);
  const keyboardUp = keyboard !== null;
  // Glide to the globe once, as the keyboard comes up; the globe shrinks in CSS meanwhile.
  useEffect(() => {
    const stage = stageRef.current;
    if (!keyboardUp || !stage) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const align = (behavior: ScrollBehavior) => {
      const offset = stage.getBoundingClientRect().top - KEYBOARD_MARGIN;
      if (Math.abs(offset) > 2) window.scrollTo({ top: window.scrollY + offset, behavior });
    };
    align(still ? "instant" : "smooth");
    // The browser scrolls the focused field into view on its own as the keyboard opens, and can do it
    // after the glide above, cancelling it while the globe is still big; once the globe has shrunk the
    // page is left scrolled past it. Check again once all that has settled.
    const globe = stage.querySelector(".globe");
    const settle = (e: Event) => {
      if (e.target === globe) align("smooth");
    };
    globe?.addEventListener("transitionend", settle);
    const late = window.setTimeout(() => align("smooth"), SETTLE_MS);
    return () => {
      globe?.removeEventListener("transitionend", settle);
      window.clearTimeout(late);
    };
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
          dots={NO_DOTS}
          pins={pins}
          arrow={arrow}
          balloon={balloon}
          horizon
          focus={focus}
          label={t.hotcold.globeLabel(round.guesses.length)}
          nameOf={(numeric) => countryByNumeric.get(numeric)?.name[locale] ?? null}
          zoomInLabel={t.globe.zoomIn}
          zoomOutLabel={t.globe.zoomOut}
        />
        {lastId && (
          <p className="hotcold-caption" aria-hidden="true">
            <span className="hotcold-caption-dot" style={{ background: lastColor }} />
            <span className="truncate">
              <BalloonLabel id={lastId} target={round.target} won={won} locale={locale} />
            </span>
          </p>
        )}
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
            {/* On a phone the daily page has the intro in a tip by the title, to keep the globe and the field in view. */}
            <p className={`hotcold-intro mb-3 text-muted${introInTitle ? " max-split:hidden" : ""}`}>{t.hotcold.intro}</p>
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
                const way = isTarget ? null : heading(getCountry(g.id).latlng, target.latlng);
                return (
                  <GuessRow
                    key={g.id}
                    isTarget={isTarget}
                    color={isTarget ? TARGET_COLOR : heatColor(g.heat)}
                    name={getCountry(g.id).name[locale]}
                    detail={isTarget ? "✓" : g.km === 0 ? t.hotcold.atBorder : t.hotcold.km(nf.format(g.km))}
                    heading={
                      way ? { degrees: way.degrees, label: t.compass[way.point], srPrefix: t.hotcold.head } : undefined
                    }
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

/** Under the balloon: the country, how far and which way to the answer, and how warm; or the landing. */
function BalloonLabel({ id, target, won, locale }: { id: string; target: string; won: boolean; locale: Locale }) {
  const t = CONTENT[locale];
  const country = getCountry(id);
  const name = country.name[locale];
  if (id === target) {
    return (
      <>
        {name} <span className="font-normal text-muted">· {won ? t.hotcold.found : t.hotcold.wasHere}</span>
      </>
    );
  }
  const d = km(id, target);
  const way = heading(country.latlng, getCountry(target).latlng);
  const nf = new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en");
  return (
    <>
      {name}{" "}
      <span className="font-normal text-muted">
        · {d === 0 ? t.hotcold.atBorder : t.hotcold.km(nf.format(d))}{" "}
        <HeadingArrow degrees={way.degrees} className="align-[-0.17em] text-ink" /> {t.compass[way.point]}
        {d > 0 && ` · ${t.hotcold.temperature[temperature(d)]}`}
      </span>
    </>
  );
}
