"use client";

import dynamic from "next/dynamic";
import { use, useMemo, useRef, useState } from "react";
import { browser } from "react-dom";
import { CONTENT, reviewWhen, ROUTES } from "@/content";
import { balloonAltitude, latestTrend, rankGuesses, temperature } from "@/engine/hotcold";
import { heat } from "@/engine/distance";
import { pointToward } from "@/engine/geo";
import { isHidden } from "@/engine/server-round";
import { inOvertime, isUntouched } from "@/engine/round";
import { roundScore } from "@/engine/scoring";
import type { Locale } from "@/engine/types";
import { HEAT_GRADIENT, heatColor } from "@/globe/palette";
import { buildShareText, shareUrl, useDailyRound } from "@/lib/daily-round";
import { useHeight } from "@/lib/use-height";
import { useKeyboardAlign, useKeyboardRoom, useMomentAlign } from "@/lib/use-keyboard-room";
import { clueFor, headingFor, roundKm } from "@/lib/clues";
import { countryByNumeric, getCountry, lngLat, zoomToFit } from "@/lib/game-data";
import { CountryCard } from "@/ui/CountryCard";
import { GuessInput } from "@/ui/GuessInput";
import { GuessList } from "@/ui/GuessList";
import { GuessRow } from "@/ui/GuessRow";
import { HeadingArrow } from "@/ui/HeadingArrow";
import { OvertimeHints, OvertimePanel, overtimeOnPhone } from "@/ui/OvertimePanel";
import { ResultPanel } from "@/ui/ResultPanel";
import type { GlobeArrow, GlobeBalloon, GlobePin } from "@/globe/Globe";
import { ASIDE, BUTTON_QUIET, GLASS, GROUP_TITLE } from "@/ui/styles";
import { loadGlobe, preloadGlobe } from "@/globe/load";
import { GLOBE, HORIZON_GLOBE, SKY } from "@/globe/styles";
import { guessMessage, useMoveMessage, type BoardProps } from "./board";
import { RankedNotice } from "./RankedNotice";

preloadGlobe();
const Globe = dynamic(loadGlobe, {
  ssr: false,
  // The empty sky of the horizon view, until the globe loads.
  loading: () => (
    <div className={`${GLOBE} ${HORIZON_GLOBE}`}>
      <div className={SKY} />
    </div>
  ),
});

const TARGET_COLOR = "var(--orb-known)";
const MAX_REVEAL_ZOOM = 5;
/** Where the balloon hangs over the answer it did not find. */
const REVEAL_ALTITUDE = 0.35;
const NO_DOTS: never[] = [];
const NONE: readonly string[] = [];
/** A guess whose clue has not come yet. */
const WAITING_COLOR = "var(--line-strong)";

/** Today's Hot/Cold challenge. */
export default function HotCold({ locale }: { locale: Locale }) {
  use(browser("The daily round lives in localStorage and depends on today's date."));
  const t = CONTENT[locale];
  const { day, round, limit, card, step, serverChecked, sending, onTyping, guess, surrender, hint } = useDailyRound("hotcold");
  return (
    <HotColdBoard
      // Another day starts with nothing of the last one on screen.
      key={day}
      locale={locale}
      round={round}
      limit={limit}
      onGuess={guess}
      sending={sending}
      onTyping={onTyping}
      onHint={hint}
      onGiveUp={surrender}
      aside
      notice={<RankedNotice locale={locale} mode="hotcold" untouched={isUntouched(round)} serverChecked={serverChecked} />}
      result={
        <ResultPanel
          locale={locale}
          round={round}
          limit={limit}
          score={roundScore(round, "hotcold")}
          play={{
            kind: "daily",
            shareText: buildShareText(t, "hotcold", day, round, shareUrl(locale, "hotcold", day, round)),
          }}
          practice={card && card.due > day ? { when: reviewWhen(t, card.due - day), href: ROUTES[locale].practice } : undefined}
          step={step}
          t={t.result}
          climb={t.climb}
        />
      }
    />
  );
}

/** One Hot/Cold round: the globe of guesses coloured by distance, the input and the ranked list. */
export function HotColdBoard({ locale, round, limit, onGuess, sending = NONE, onTyping, onHint, onGiveUp, notice, result, aside }: BoardProps) {
  const t = CONTENT[locale];
  const [moveMessage, runMove, waiting] = useMoveMessage(t.guess);
  /** Whether the player has made a move since the page opened. */
  const [played, setPlayed] = useState(false);
  const run = (move: BoardProps["onHint"]) => {
    setPlayed(true);
    return runMove(move);
  };
  const overtime = inOvertime(round, limit);
  const used = round.guesses.length;
  const finished = round.status !== "playing";
  const kmTo = useMemo(() => roundKm(round), [round]);
  const ranked = rankGuesses(round.guesses, round.target, kmTo);
  const nf = new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en");

  // The answer, once the round has ended: until then the daily server keeps it.
  const target = isHidden(round) ? null : getCountry(round.target);
  const won = round.status === "won";
  const waitingId = finished ? undefined : sending.at(-1);
  const lastId = finished ? round.target : (waitingId ?? round.guesses.at(-1));
  const lastColor = !lastId ? undefined : waitingId ? WAITING_COLOR : lastId === round.target ? TARGET_COLOR : heatColor(heat(clueFor(round, lastId).km));

  const { fills, pins, arrow, balloon } = useMemo(() => {
    const fills = new Map<string, string>();
    const pins: GlobePin[] = [];
    const shown = finished && !round.guesses.includes(round.target) ? [...round.guesses, round.target] : round.guesses;
    const last = finished ? round.target : round.guesses.at(-1);
    for (const id of shown) {
      const country = getCountry(id);
      const isTarget = id === round.target;
      const d = clueFor(round, id).km;
      const warmth = isTarget ? 1 : heat(d);
      const color = isTarget ? TARGET_COLOR : heatColor(warmth);
      fills.set(country.numeric, color);
      pins.push({
        lnglat: lngLat(country),
        color,
        numeric: country.numeric,
      });
    }
    for (const id of finished ? NONE : sending) {
      const country = getCountry(id);
      fills.set(country.numeric, WAITING_COLOR);
      pins.push({ lnglat: lngLat(country), color: WAITING_COLOR, numeric: country.numeric });
    }

    const lastGuess = round.guesses.at(-1);
    const arrow: GlobeArrow | null =
      !finished && !sending.length && lastGuess && lastGuess !== round.target
        ? {
            from: lngLat(getCountry(lastGuess)),
            // Only the direction is drawn, so a hidden answer needs just its bearing.
            to: target ? lngLat(target) : pointToward(lngLat(getCountry(lastGuess)), clueFor(round, lastGuess).bearing),
            color: heatColor(heat(clueFor(round, lastGuess).km)),
          }
        : null;

    const balloon: GlobeBalloon = {
      altitude: !last
        ? 1
        : won || !finished
          ? balloonAltitude(last, round.target, kmTo)
          : REVEAL_ALTITUDE,
      flame: lastGuess
        ? lastGuess === round.target
          ? TARGET_COLOR
          : heatColor(heat(clueFor(round, lastGuess).km))
        : heatColor(0),
      trend: sending.length || (finished && !won) ? null : latestTrend(round.guesses, round.target, kmTo),
    };

    return {
      fills,
      pins,
      arrow,
      balloon,
    };
  }, [round, sending, target, finished, won, kmTo]);

  // One object from when the guess is sent to when its clue comes, so the balloon sets off at once and flies once.
  const focus = useMemo(() => {
    if (!lastId) return null;
    const country = getCountry(lastId);
    // At the end, zoom so even a small answer is plain to see.
    return { lnglat: lngLat(country), zoom: finished ? zoomToFit(country, MAX_REVEAL_ZOOM) : undefined };
  }, [lastId, finished]);

  // On a phone the keyboard covers half the screen: shrink the globe so it still shows above the field.
  const boardRef = useRef<HTMLDivElement>(null);
  const keyboard = useKeyboardRoom(boardRef);
  const keyboardUp = keyboard !== null;
  const [hintsRef, hintsHeight] = useHeight();
  // Glide to the globe once, as the keyboard comes up; the globe shrinks in CSS meanwhile.
  useKeyboardAlign(boardRef, keyboardUp);
  // The end of the round shows from the top of the board; one that ended before, or on another device, leaves the page alone.
  useMomentAlign(boardRef, finished && played ? 1 : 0);

  return (
    <div
      ref={boardRef}
      className={`grid grid-cols-1 gap-5 max-split:data-keyboard:gap-3 max-split:data-keyboard:pb-(--keyboard-covered) split:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] split:items-start ${aside ? ASIDE.board : ""}`}
      data-keyboard={keyboard ? "" : undefined}
      style={
        {
          "--hints": `${hintsHeight}px`,
          ...(keyboard && {
            "--keyboard-visible": `${keyboard.visible}px`,
            "--keyboard-covered": `${keyboard.covered}px`,
            "--below-globe": lastId ? BELOW_GLOBE.guessed : BELOW_GLOBE.empty,
          }),
        } as React.CSSProperties
      }
    >
      <div className={`split:sticky split:top-4 ${aside ? ASIDE.stage : ""}`}>
        <Globe
          fills={fills}
          dots={NO_DOTS}
          pins={pins}
          arrow={arrow}
          balloon={balloon}
          horizon
          focus={focus}
          label={t.hotcold.globeLabel(round.guesses.length)}
          // While playing, only countries already guessed are named on tap: naming the rest would give the answer away.
          nameOf={(numeric) => {
            const country = countryByNumeric.get(numeric);
            if (!country) return null;
            return finished || round.guesses.includes(country.id) ? country.name[locale] : null;
          }}
          zoomInLabel={t.globe.zoomIn}
          zoomOutLabel={t.globe.zoomOut}
        />
        {lastId && (
          <p
            className={`${GLASS} @container mt-2.5 flex items-center gap-2.5 rounded-full! px-4 py-2 sideways:mt-1.5 sideways:py-1 text-[0.9375rem] leading-[1.35] font-semibold whitespace-nowrap text-ink`}
            aria-hidden="true"
          >
            <span className="size-4 flex-none rounded-full shadow-[inset_0_0_0_1.5px_var(--guess-edge)]" style={{ background: lastColor }} />
            {waitingId ? (
              <>
                <span className="-mr-1.5 truncate">{getCountry(waitingId).name[locale]}</span>
                <span className="flex-none font-normal text-muted">· {t.guess.waiting}</span>
              </>
            ) : (
              <BalloonLabel round={round} id={lastId} won={won} locale={locale} />
            )}
          </p>
        )}
        {/* The last guess already names its temperature: with the keyboard up, the globe gets this room. */}
        <div
          className={`mt-2 flex items-center gap-2 text-[0.8125rem] text-muted sideways:mt-1 sideways:leading-4 ${finished ? "max-split:hidden" : lastId ? "max-split:in-data-keyboard:hidden" : ""}`}
          aria-hidden="true"
        >
          <span>{t.hotcold.legendCold}</span>
          <span className="h-2.5 flex-1 rounded-full" style={{ background: HEAT_GRADIENT }} />
          <span>{t.hotcold.legendHot}</span>
        </div>
        <p className="mt-2 text-center text-[0.8125rem] text-muted pointer-coarse:hidden">{t.hotcold.globeHint}</p>
      </div>

      <div className={`grid min-w-0 grid-cols-1 gap-4 ${aside ? ASIDE.field : ""}`}>
        {finished && result}
        {finished && target && <CountryCard country={target} locale={locale} t={t} />}
        <div className={`${GLASS} p-4 md:p-5`}>
          {!finished && (
            <>
              {/* On a phone the intro is in a tip above the globe, to keep the globe and the field in view. */}
              <p className="mb-3 text-muted max-split:hidden">{t.hotcold.intro}</p>
              {notice}
              {overtime && (
                <OvertimeHints ref={hintsRef} round={round} target={target} facts={round.hintFacts} locale={locale} t={t.overtime} />
              )}
              <GuessInput
                locale={locale}
                t={t.guess}
                onTyping={onTyping}
                onGuess={async (country) => {
                  setPlayed(true);
                  return guessMessage(await onGuess(country.id), t.guess);
                }}
                phone={
                  overtime
                    ? {
                        error: moveMessage,
                        ...overtimeOnPhone({
                          round,
                          limit,
                          t: t.overtime,
                          waiting,
                          onHint: () => run(onHint),
                          onGiveUp: () => run(onGiveUp),
                        }),
                      }
                    : null
                }
              />
              {moveMessage && (
                <p className={`mt-1 text-[0.9375rem] font-semibold text-error ${overtime ? "max-split:hidden" : ""}`} role="alert">
                  {moveMessage}
                </p>
              )}
              {overtime && (
                <OvertimePanel
                  round={round}
                  limit={limit}
                  target={target}
                  facts={round.hintFacts}
                  locale={locale}
                  t={t.overtime}
                  giveUpLabel={t.hotcold.giveUp}
                  waiting={waiting}
                  onHint={() => run(onHint)}
                  onGiveUp={() => run(onGiveUp)}
                />
              )}
            </>
          )}

          {ranked.length + sending.length === 0 ? (
            <p className="mt-2 text-muted">{t.hotcold.empty}</p>
          ) : (
            <section aria-labelledby="guesses-title">
              <h2 id="guesses-title" className={`${GROUP_TITLE} mb-2`}>
                {t.hotcold.closest} ·{" "}
                {used <= limit ? t.overtime.used(used, limit) : `${t.overtime.used(limit, limit)} +${used - limit}`}
              </h2>
              <GuessList over={finished} keep="first" t={t.result}>
                {/* Above the ranked ones, until the clue gives it a place. */}
                {(finished ? NONE : sending).toReversed().map((id) => (
                  <GuessRow key={id} waiting color={WAITING_COLOR} name={getCountry(id).name[locale]} detail={t.guess.waiting} />
                ))}
                {ranked.map((g) => {
                  const isTarget = g.id === round.target;
                  const way = isTarget ? null : headingFor(round, g.id);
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
              </GuessList>
            </section>
          )}

          {!finished && !overtime && used > 0 && (
            <button type="button" className={`${BUTTON_QUIET} mt-4 w-full`} aria-busy={waiting || undefined} onClick={() => run(onGiveUp)}>
              {t.hotcold.giveUp}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * What the globe leaves for the rest above the keyboard: the legend, or the last guess once there is one,
 * the panel's edge, the field, and the error line and the suggestions under it. With less room than that
 * under the field, Chrome scrolls the page as the player types.
 */
const BELOW_GLOBE = { empty: "12.75rem", guessed: "14.25rem" };

/** Under the balloon: how warm the guess was, the country, how far and which way to the answer; or the landing. */
function BalloonLabel({ round, id, won, locale }: { round: BoardProps["round"]; id: string; won: boolean; locale: Locale }) {
  const t = CONTENT[locale];
  const country = getCountry(id);
  const name = country.name[locale];
  if (id === round.target) {
    return (
      <>
        <span className="-mr-1.5 truncate">{name}</span> <span className="flex-none font-normal text-muted">· {won ? t.hotcold.found : t.hotcold.wasHere}</span>
      </>
    );
  }
  const d = clueFor(round, id).km;
  const way = headingFor(round, id);
  const nf = new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en");
  return (
    <>
      {/* Beside the field of the smallest phone, the colour alone tells the temperature. */}
      {d > 0 && <span className="flex-none text-[1.125rem] tracking-[-0.02em] sideways:leading-none sideways:@max-[17rem]:hidden">{t.hotcold.temperature[temperature(d)]}</span>}
      {/* A long name gives way to the distance and the arrow. */}
      <span className="-mr-1.5 truncate">{name}</span>
      <span className="flex-none font-normal text-muted">
        · {d === 0 ? t.hotcold.atBorder : t.hotcold.km(nf.format(d))}{" "}
        <HeadingArrow degrees={way.degrees} className="align-[-0.17em] text-ink" />
        <span className="max-[26rem]:hidden sideways:hidden"> {t.compass[way.point]}</span>
      </span>
    </>
  );
}
