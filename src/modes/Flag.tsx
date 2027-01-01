"use client";

import dynamic from "next/dynamic";
import { use, useMemo, useRef, useState } from "react";
import { browser } from "react-dom";
import { CONTENT, reviewWhen, ROUTES } from "@/content";
import { heat } from "@/engine/distance";
import { FLAG_COLUMNS, FLAG_TILES, revealOrder, visibleTiles } from "@/engine/flag";
import { isHidden } from "@/engine/server-round";
import { inOvertime, isUntouched } from "@/engine/round";
import { roundScore } from "@/engine/scoring";
import type { Locale } from "@/engine/types";
import type { GlobeDot, GlobePin } from "@/globe/Globe";
import { heatColor } from "@/globe/palette";
import { loadGlobe } from "@/globe/load";
import { GLOBE_LOADING } from "@/globe/styles";
import { buildShareText, shareUrl, useDailyRound } from "@/lib/daily-round";
import { clueFor, headingFor } from "@/lib/clues";
import { km } from "@/lib/distances";
import { countryByNumeric, flagSrc, getCountry, lngLat, needsDot, zoomToFit } from "@/lib/game-data";
import { useHeight } from "@/lib/use-height";
import { useKeyboardAlign, useKeyboardRoom, useMomentAlign } from "@/lib/use-keyboard-room";
import { CountryCard } from "@/ui/CountryCard";
import { GuessInput } from "@/ui/GuessInput";
import { GuessList } from "@/ui/GuessList";
import { GuessRow } from "@/ui/GuessRow";
import { OvertimeHints, OvertimePanel, overtimeOnPhone } from "@/ui/OvertimePanel";
import { ResultPanel } from "@/ui/ResultPanel";
import { ASIDE, BUTTON_QUIET, GLASS, GROUP_TITLE } from "@/ui/styles";
import { guessMessage, useMoveMessage, type BoardProps } from "./board";
import { RankedNotice } from "./RankedNotice";

/** A tile of the flag veil, hatched. */
const TILE =
  "border border-stamp-paper bg-tile bg-[repeating-linear-gradient(45deg,transparent_0_10px,var(--tile-mark)_10px_12px)] transition-opacity duration-[450ms] ease-[ease]";

const Globe = dynamic(loadGlobe, {
  ssr: false,
  loading: () => <div className={GLOBE_LOADING} />,
});

const TARGET_COLOR = "var(--orb-known)";
/** Enough zoom to make a small country plain to see while keeping its neighbours in view. */
const MAX_REVEAL_ZOOM = 3;

const NONE: readonly string[] = [];

/** Today's Flag challenge. */
export default function Flag({ locale }: { locale: Locale }) {
  use(browser("The daily round lives in localStorage and depends on today's date."));
  const t = CONTENT[locale];
  const { day, round, limit, card, step, flagUrl, serverChecked, sending, onTyping, guess, surrender, hint } = useDailyRound("flag");
  return (
    <FlagBoard
      // Another day starts with nothing of the last one on screen.
      key={day}
      locale={locale}
      round={round}
      limit={limit}
      tileSeed={day}
      flagUrl={flagUrl}
      onGuess={guess}
      sending={sending}
      onTyping={onTyping}
      onHint={hint}
      onGiveUp={surrender}
      notice={<RankedNotice locale={locale} mode="flag" untouched={isUntouched(round)} serverChecked={serverChecked} />}
      result={
        <ResultPanel
          locale={locale}
          round={round}
          limit={limit}
          score={roundScore(round, "flag")}
          play={{
            kind: "daily",
            shareText: buildShareText(t, "flag", day, round, shareUrl(locale, "flag", day, round)),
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

/** Once the round ends, where the flag's country lies, with the misses coloured by distance. */
function WhereItIs({ round, locale }: { round: BoardProps["round"]; locale: Locale }) {
  const t = CONTENT[locale];
  const target = getCountry(round.target);
  const { fills, dots, pins, focus } = useMemo(() => {
    const fills = new Map<string, string>();
    const dots: GlobeDot[] = [];
    for (const id of round.guesses) {
      if (id === round.target) continue;
      const country = getCountry(id);
      const d = km(id, round.target);
      const color = heatColor(d === 0 ? 1 : heat(d));
      fills.set(country.numeric, color);
      if (needsDot(country)) dots.push({ lnglat: lngLat(country), color, numeric: country.numeric });
    }
    fills.set(target.numeric, TARGET_COLOR);
    // A pin, as in Hot/Cold: colour alone does not show an archipelago.
    const pins: GlobePin[] = [{ lnglat: lngLat(target), color: TARGET_COLOR, numeric: target.numeric }];
    return { fills, dots, pins, focus: { lnglat: lngLat(target), zoom: zoomToFit(target, MAX_REVEAL_ZOOM) } };
  }, [round.guesses, round.target, target]);

  return (
    <section className={`${GLASS} p-4 md:p-5`} aria-labelledby="where-title">
      <h2 id="where-title" className={`${GROUP_TITLE} mb-2`}>
        {t.flag.whereTitle}
      </h2>
      <div className="mx-auto max-w-[26rem] max-split:max-w-[max(34svh,11rem)]">
        <Globe
          fills={fills}
          dots={dots}
          pins={pins}
          focus={focus}
          label={t.flag.globeLabel(target.name[locale])}
          nameOf={(numeric) => countryByNumeric.get(numeric)?.name[locale] ?? null}
          zoomInLabel={t.globe.zoomIn}
          zoomOutLabel={t.globe.zoomOut}
        />
      </div>
    </section>
  );
}

/** The chances left, or the overtime sign, under the flag. */
const CHANCES = "mt-3 text-center text-[1.125rem] font-semibold";

/** Beside the flag, the line needs no gap over it. */
const CHANCES_LEVEL = "max-split:landscape:not-in-data-keyboard:mt-0";

/** The stage of the daily flag, on a phone on its side: the flag and, beside it, the chances left. */
const CHANCES_BESIDE =
  "max-split:landscape:not-in-data-keyboard:flex max-split:landscape:not-in-data-keyboard:items-center max-split:landscape:not-in-data-keyboard:justify-center max-split:landscape:not-in-data-keyboard:*:mx-0 max-split:landscape:not-in-data-keyboard:gap-5";

/** What the panel says above the field: on a phone on its side it goes beside the flag too. */
const NOTICE_IN_PANEL = "max-split:landscape:not-in-data-keyboard:hidden";
const NOTICE_BESIDE = "mt-1 hidden max-split:landscape:not-in-data-keyboard:block";

/** One Flag round: the veiled flag, the input and each miss with its distance and direction. */
export function FlagBoard({
  locale,
  round,
  limit,
  tileSeed,
  flagUrl,
  onGuess,
  sending = NONE,
  onTyping,
  onHint,
  onGiveUp,
  notice,
  aside,
  result,
}: BoardProps & { tileSeed: number | string; flagUrl?: string }) {
  const t = CONTENT[locale];
  const [moveMessage, runMove, waiting] = useMoveMessage(t.guess);
  /** Whether the player has made a move since the page opened. */
  const [played, setPlayed] = useState(false);
  const run = (move: BoardProps["onHint"]) => {
    setPlayed(true);
    return runMove(move);
  };
  const overtime = inOvertime(round, limit);
  const finished = round.status !== "playing";
  // The answer, once the round has ended: until then the daily server keeps it and serves the picture.
  const target = isHidden(round) ? null : getCountry(round.target);
  const flagImage = target && (finished || !flagUrl) ? flagSrc(target) : flagUrl;
  const visible = visibleTiles(revealOrder(tileSeed), round);
  // The picture that failed to load, if any; a retry mounts the image again to ask once more.
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const nf = new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en");

  // On a phone the keyboard covers half the screen: shrink the flag so it still shows above the field,
  // and glide to it once. 13.5rem is the count of chances, the gap, the panel's edge, the field, and the error line
  // and the suggestions under it, besides the hints: with less room than that, Chrome scrolls the page as the player types.
  const boardRef = useRef<HTMLDivElement>(null);
  const keyboard = useKeyboardRoom(boardRef);
  useKeyboardAlign(boardRef, keyboard !== null);
  const [hintsRef, hintsHeight] = useHeight();
  // The end of the round shows from the top of the board; one that ended before, or on another device, leaves the page alone.
  useMomentAlign(boardRef, finished && played ? 1 : 0);
  // Once the round is over, the flag always stands beside the result.
  const beside = aside || finished;

  return (
    <div
      ref={boardRef}
      className={`grid grid-cols-1 gap-5 max-split:data-keyboard:gap-3 max-split:data-keyboard:pb-(--keyboard-covered) split:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] split:items-start ${beside ? ASIDE.board : ""}`}
      data-keyboard={keyboard ? "" : undefined}
      style={
        {
          "--hints": `${hintsHeight}px`,
          ...(keyboard && { "--keyboard-visible": `${keyboard.visible}px`, "--keyboard-covered": `${keyboard.covered}px` }),
        } as React.CSSProperties
      }
    >
      <div className={`split:sticky split:top-4 ${beside ? ASIDE.stage : CHANCES_BESIDE}`}>
        <figure className="relative mx-auto max-split:landscape:not-in-data-keyboard:shrink-0 aspect-[4/3] w-full max-w-[30rem] overflow-hidden max-split:landscape:not-in-data-keyboard:max-w-[52svh] rounded-[1.625rem] border-[5px] border-stamp-paper shadow-glass transition-[width] duration-320 ease-[cubic-bezier(0.2,0,0,1)] max-split:in-data-keyboard:w-[min(100%,max(7rem,calc((var(--keyboard-visible)-var(--below-flag,13.5rem)-var(--hints))*4/3)))]">
          {/* eslint-disable-next-line @next/next/no-img-element -- static SVG flags */}
          <img
            key={attempt}
            src={flagImage}
            onError={() => setFailed(flagImage ?? null)}
            onLoad={() => setFailed(null)}
            alt={finished && target ? t.flag.altFull(target.name[locale]) : t.flag.alt}
            className="block size-full object-cover select-none"
            draggable={false}
          />
          <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${FLAG_COLUMNS}, 1fr)` }} aria-hidden="true">
            {Array.from({ length: FLAG_TILES }, (_, i) => (
              <span key={i} className={`${TILE} ${visible.has(i) ? "opacity-0" : ""}`} />
            ))}
          </div>
          {failed !== null && failed === flagImage && (
            <div className="absolute inset-0 grid place-content-center justify-items-center gap-3 bg-paper p-4 text-center" role="alert">
              <p className="font-semibold">{t.flag.loadError}</p>
              <button
                type="button"
                className={BUTTON_QUIET}
                onClick={() => {
                  setFailed(null);
                  setAttempt((n) => n + 1);
                }}
              >
                {t.flag.retry}
              </button>
            </div>
          )}
        </figure>
        {!finished && !overtime && (
          <div className="text-center">
            <p className={`${CHANCES} ${aside ? "" : CHANCES_LEVEL}`}>{t.flag.left(limit - round.guesses.length)}</p>
            <div className={NOTICE_BESIDE}>{notice}</div>
          </div>
        )}
        {/* On a phone overtime takes the line of the chances left, so the field stays where it was. */}
        {!finished && overtime && (
          <p className={`${CHANCES} ${aside ? "" : CHANCES_LEVEL} split:hidden`} aria-hidden="true">
            ⏱️ {t.overtime.title}
          </p>
        )}
      </div>

      <div className={`grid min-w-0 grid-cols-1 gap-4 ${beside ? ASIDE.field : ""}`}>
        {finished && (
          <>
            {result}
            <WhereItIs round={round} locale={locale} />
            {target && <CountryCard country={target} locale={locale} t={t} />}
          </>
        )}
        <div className={`${GLASS} p-4 md:p-5`}>
          {!finished && (
            <>
              {/* On a phone the intro is in a tip above the flag, to keep the flag and the field in view. */}
              <p className="mb-3 text-muted max-split:hidden">{t.flag.intro}</p>
              <div className={NOTICE_IN_PANEL}>{notice}</div>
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

          {round.guesses.length + sending.length === 0 ? (
            <p className="mt-2 text-muted">{t.flag.empty}</p>
          ) : (
            <GuessList over={finished} keep="last" t={t.result}>
              {round.guesses.map((id) => {
                const country = getCountry(id);
                if (id === round.target) {
                  return <GuessRow key={id} isTarget color="var(--orb-known)" name={country.name[locale]} detail="✓" />;
                }
                const d = clueFor(round, id).km;
                const way = headingFor(round, id);
                return (
                  <GuessRow
                    key={id}
                    color={heatColor(d === 0 ? 1 : heat(d))}
                    name={country.name[locale]}
                    detail={d === 0 ? t.hotcold.atBorder : t.hotcold.km(nf.format(d))}
                    heading={{ degrees: way.degrees, label: t.compass[way.point], srPrefix: t.hotcold.head, arrowOnly: true }}
                  />
                );
              })}
              {(finished ? NONE : sending).map((id) => (
                <GuessRow key={id} waiting color="var(--line-strong)" name={getCountry(id).name[locale]} detail={t.guess.waiting} />
              ))}
            </GuessList>
          )}
        </div>
      </div>
    </div>
  );
}
