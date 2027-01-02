"use client";

import Link from "next/link";
import { use, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { browser } from "react-dom";
import { ALL_BANDS, BAND_COLORS, WRONG_COLOR } from "@/climb/bands";
import { Climb, type ClimbHandle } from "@/climb/Climb";
import { FlatClimb } from "@/climb/FlatClimb";
import type { SceneState } from "@/climb/scene";
import { CONTENT, ROUTES, type Content } from "@/content";
import { challengeNumber } from "@/engine/daily";
import { highestPeak, PEAKS, type PeakId } from "@/engine/peaks";
import { altitude, currentPrompt, isUsed, PROMPTS_PER_ROUND, rarestAnswer, SUMMIT_M, type Band, type PathRound, type Prompt } from "@/engine/prompts";
import { climbGrid } from "@/engine/share";
import type { Locale } from "@/engine/types";
import { ZOOM_BUTTON } from "@/globe/styles";
import { getCountry } from "@/lib/game-data";
import { heightText, wholeMetres } from "@/lib/metres";
import { useDailyPath, useFreePath, type DailyPath, type PathGame } from "@/lib/path-round";
import { questionText, whyNot } from "@/lib/question-text";
import { useKeyboardRoom } from "@/lib/use-keyboard-room";
import { useRest } from "@/lib/use-rest";
import { Countdown } from "@/ui/Countdown";
import { GuessInput } from "@/ui/GuessInput";
import { InfoTip } from "@/ui/InfoTip";
import { OtherDailies } from "@/ui/NextDaily";
import { ShareButton } from "@/ui/ShareButton";
import { BUTTON_PRIMARY, BUTTON_QUIET, HEADLINE, SWATCH, TEXT_LINK } from "@/ui/styles";
import { UnlockNotice } from "@/ui/UnlockNotice";
import { RankedNotice } from "./RankedNotice";

/** Solid: frosted glass over a scene that never stops costs the phone too much. */
const PANEL = "rounded-[1.625rem] border border-glass-edge bg-panel shadow-glass";
const CARD = `${PANEL} w-full max-w-[38rem] self-center p-4 md:p-5 low:p-3 sideways:in-data-[keyboard=tight]:py-1.5!`;
const QUESTION = `${HEADLINE} text-[1.375rem] leading-[1.15] outline-none md:text-[1.75rem] in-data-[keyboard=tight]:text-[1.125rem]! sideways:in-data-[keyboard=tight]:leading-[1.1]`;
/** The question already answered, over its result: only read aloud on the shortest phones, upright or on their side. */
const ASKED = "text-[0.875rem] leading-snug text-muted low:[@media(30rem<height<=38rem)]:sr-only low:[@media(width<35rem)_and_(height<=30rem)]:sr-only low:[@media(height<22.5rem)]:sr-only";
/** Without the 3D, a low screen gives the scale the middle of the top row, between its two panels. */
const FLAT_HEAD = "split:[@media(height<=50rem)]:absolute split:[@media(height<=50rem)]:inset-x-0 split:[@media(height<=50rem)]:top-0";
const FLAT_STAGE = "split:[@media(height<=50rem)]:min-h-60";
/** And in a flight the card leaves its room to the scale, as it does to the 3D. */
const FLAT_CARD = "inert:absolute inert:inset-x-0 inert:bottom-0 inert:mx-auto";
/** On a phone on its side with the keyboard up, the stage is as high as what is left and stays there, even beside a card that has to scroll. */
const SIDE_STAGE = "sideways:in-data-[keyboard=tight]:sticky sideways:in-data-[keyboard=tight]:top-1 sideways:in-data-[keyboard=tight]:max-h-[calc(var(--keyboard-visible)-0.5rem)]";
/** On a phone on its side, the card takes the whole height beside the scene or the globe, with the title and the height over them. */
const SIDE = {
  head: "sideways:col-start-1 sideways:row-start-1 sideways:max-[45rem]:gap-1 sideways:max-[45rem]:*:px-2",
  title: "sideways:max-[52rem]:text-[1rem]",
  /** The narrowest have no room for both beside the title: the rules on the first question, when the height is still zero, and the height from then on. */
  tip: "sideways:max-[45rem]:hidden",
  /** Its note opens over the card too, or it would be too tall for the screen. */
  note: "sideways:*:[[role=note]]:max-w-[20rem]",
  zero: "sideways:max-[45rem]:sr-only",
  meter: "sideways:max-[52rem]:text-[1.125rem] sideways:max-[45rem]:text-[1rem]",
  stage: "sideways:row-start-2",
  card: "sideways:row-start-1 sideways:row-span-2 sideways:-mt-1.5 sideways:in-data-keyboard:mt-0 sideways:py-2!",
  question: "sideways:text-[1.25rem] sideways:max-[45rem]:text-[1.125rem]",
};
/** There the end shows its title, what it unlocked and the button to share on the first screen, down to the shortest phones, and the scene stays on it too. */
const SIDE_END = {
  stage: "sideways:max-h-[calc(100dvh-9.5rem)]",
  title: "sideways:text-[1.25rem] sideways:max-[45rem]:text-[1.125rem]",
  missing: "sideways:mt-0.5 sideways:text-[0.875rem] sideways:leading-snug",
  /** Already in the panel over the scene. */
  height: "sideways:[@media(height<22.5rem)]:sr-only",
  gap: "mt-3 sideways:mt-2",
};
/** And as the card of a result leaves, it takes no room, so the scene keeps its height. */
const SIDE_LEAVING = "sideways:inert:absolute sideways:inert:inset-x-0 sideways:inert:bottom-0";
/** Too narrow a card for the name of every band in its button: only the one being read has it, and takes the width left. */
const NARROW_BANDS = {
  group: "sideways:max-[53rem]:flex",
  band: "sideways:max-[53rem]:w-11 sideways:max-[53rem]:flex-none sideways:max-[53rem]:px-0 sideways:max-[53rem]:aria-pressed:flex-1",
  count: "sideways:max-[53rem]:gap-1",
  otherLabel: "sideways:max-[53rem]:hidden",
};
/** With less than this left above the keyboard, in CSS pixels, the question is set smaller to leave room to the balloon. */
const TIGHT_ROOM = 352;
const ZOOM_STEP = 1.6;
/** How long the news of a flight stays after it. */
const NEWS_MS = 2600;
/** The least each peak passed stays in the news before the next one takes its place. */
const READ_MS = 2000;

const BROWSER_ONLY = "The round is saved in this browser.";

/** The climb of the day: the same questions for everyone, once. */
export function DailyClimb({ locale }: { locale: Locale }) {
  use(browser(BROWSER_ONLY));
  const game = useDailyPath();
  /** The player went on from a day gone by, so the new round may take the focus. */
  const [wentOn, setWentOn] = useState(false);
  const t = CONTENT[locale].path;
  const toToday = game.toToday && (() => {
    setWentOn(true);
    game.toToday?.();
  });
  if (game.update) return <Outdated locale={locale} onReload={game.update} />;
  return (
    <Game
      // Another day starts with nothing of the last one on screen.
      key={game.day}
      locale={locale}
      game={game}
      wentOn={wentOn}
      title={
        <>
          {t.name} <span className="font-normal text-muted">{t.number(challengeNumber(game.day))}</span>
        </>
      }
      intro={t.intro}
      beforeFirst={<RankedNotice locale={locale} mode="path" untouched serverChecked={game.serverChecked} />}
      afterHeight={<DailyEnd locale={locale} game={{ ...game, toToday }} />}
      afterAnswers={<OtherDailies locale={locale} />}
    />
  );
}

/** In place of a climb that went on in a newer version of the game: answering here would write over it. */
function Outdated({ locale, onReload }: { locale: Locale; onReload: () => void }) {
  const t = CONTENT[locale].path.outdated;
  return (
    <section className={`${CARD} my-auto`}>
      <div role="alert">
        <h1 className={QUESTION}>{t.title}</h1>
        <p className="mt-2 text-muted">{t.text}</p>
      </div>
      <button type="button" className={`${BUTTON_PRIMARY} mt-4`} onClick={onReload}>
        {t.reload}
      </button>
    </section>
  );
}

/** What the height of the day leads to: what it unlocked, sharing it, the free climb and the wait for tomorrow. */
function DailyEnd({ locale, game: { day, round, toToday } }: { locale: Locale; game: DailyPath }) {
  const { path: t, result } = CONTENT[locale];
  const text = [
    `Geolarium #${challengeNumber(day)} · ${t.name} ${heightText(altitude(round.answers), locale)}`,
    climbGrid(round.answers),
    `${window.location.origin}${ROUTES[locale].path}`,
  ].join("\n");
  return (
    <>
      <UnlockNotice locale={locale} className={SIDE_END.gap} compact />
      <div className={`${SIDE_END.gap} flex flex-wrap gap-2 *:flex-1 *:px-4 *:whitespace-nowrap`}>
        <ShareButton text={text} label={t.share} copied={result.copied} />
        <Link href={ROUTES[locale].pathFree} className={`${BUTTON_QUIET} no-underline`}>
          {t.free.name}
        </Link>
      </div>
      {toToday ? (
        <button type="button" className={`${BUTTON_QUIET} mt-2 w-full`} onClick={toToday}>
          {t.toToday}
        </button>
      ) : (
        <Countdown label={result.next} />
      )}
    </>
  );
}

/** Climbs on new questions, as many as the player likes. */
export function FreeClimb({ locale }: { locale: Locale }) {
  use(browser(BROWSER_ONLY));
  const game = useFreePath();
  const { free, again } = CONTENT[locale].path;
  if (!game) return null;
  if (game.update) return <Outdated locale={locale} onReload={game.update} />;
  const daily = ROUTES[locale].path;
  return (
    <Game
      locale={locale}
      game={game}
      title={free.name}
      intro={free.intro}
      beforeFirst={
        <Link href={daily} className={`${TEXT_LINK} mt-2 inline-block text-[0.9375rem]`}>
          {free.toDaily}
        </Link>
      }
      afterAnswers={
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={`${BUTTON_PRIMARY} flex-1 whitespace-nowrap`} onClick={game.again}>
            {again}
          </button>
          <Link href={daily} className={`${BUTTON_QUIET} flex-1 whitespace-nowrap no-underline`}>
            {free.toDaily}
          </Link>
        </div>
      }
    />
  );
}

type GameProps = {
  locale: Locale;
  game: PathGame;
  /** The page was already open on another round. */
  wentOn?: boolean;
  title: ReactNode;
  /** The rules, in the note beside the title and over the first question. */
  intro: string;
  /** Under the field, until the first answer. */
  beforeFirst?: ReactNode;
  /** At the end of the round, under the height reached and under the list of answers. */
  afterHeight?: ReactNode;
  afterAnswers: ReactNode;
};

/** One climb: the scene, the question or its result over it, and the end. */
function Game({ locale, game, wentOn = false, title, intro, beforeFirst, afterHeight, afterAnswers }: GameProps) {
  const t: Content = CONTENT[locale];
  const { round, flown } = game;
  const [launched, setFlight] = useState<SceneState["flight"]>(null);
  /** The band the player chose to read in this result, if any. */
  const [picked, setPicked] = useState<Band | null>(null);
  const [look, setLook] = useState<{ id: string } | null>(null);
  /** The one on screen, then the ones waiting for their time. */
  const [[news, next], setNews] = useState<readonly string[]>([]);
  /** When the one on screen came in. */
  const shownAt = useRef(0);
  const [flat, setFlat] = useState(false);
  /** A flight has ended since the page opened, so the next question may take the focus. */
  const [moved, setMoved] = useState(wentOn);
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const meter = useRef<HTMLSpanElement>(null);
  const climb = useRef<ClimbHandle>(null);
  /** The peaks of this flight already in the news. */
  const told = useRef(new Set<PeakId>());
  const keyboard = useKeyboardRoom(root);

  const answered = round.answers.length;
  // A round begun anew in another tab ends the flight of the old one.
  const flight = answered ? launched : null;
  if (flight !== launched) {
    setFlight(null);
    setPicked(null);
    setLook(null);
  }
  const view = flight ? "flying" : flown < answered ? "reveal" : flown === PROMPTS_PER_ROUND ? "over" : "ask";
  const revealing = view === "reveal";
  const over = view === "over";
  /** On the first question. */
  const untouched = answered === 0;
  /** The question on screen, which stays there while its result flies away. */
  const asked = view === "ask" ? answered : answered - 1;
  const last = round.answers[answered - 1];
  /** A result opens on the band of the answer; a wrong one has none, so it opens on the rarest. */
  const band = picked ?? last?.band ?? 5;
  const height = altitude(round.answers.slice(0, flown));

  const state = useMemo<SceneState>(
    () => ({
      altitude: height,
      flight,
      over,
      prompt: revealing ? round.prompts[answered - 1] : currentPrompt(round),
      guess: revealing ? last.countryId : null,
      band,
      look,
    }),
    [height, flight, over, revealing, round, answered, last, band, look],
  );

  function fly() {
    setFlight(last.band ? "climb" : "gust");
    setNews([last.band ? t.path.climbing : `${t.path.gust}. ${t.path.noGain}.`]);
    told.current.clear();
    game.fly();
  }

  function pass(id: PeakId) {
    if (told.current.has(id)) return;
    const first = !told.current.size;
    told.current.add(id);
    const text = id === "everest" ? t.path.summit : t.path.passed(t.path.peaks[id]);
    setNews((queue) => (first ? [text] : [...queue, text]));
  }

  function arrive() {
    setFlight(null);
    setMoved(true);
    setPicked(null);
    setLook(null);
    const [before, now] = [altitude(round.answers.slice(0, -1)), altitude(round.answers)];
    // The title of the card says it on the summit, which comes into view where the news is.
    if (now === SUMMIT_M) return setNews([]);
    // The ones nobody saw it pass.
    for (const { id, height } of PEAKS) if (height > before && height <= now) pass(id);
  }

  useEffect(() => {
    shownAt.current = performance.now();
  }, [news]);
  useEffect(() => {
    if (!news || (flight && !next)) return;
    const timer = window.setTimeout(() => setNews((queue) => queue.slice(1)), next ? shownAt.current + READ_MS - performance.now() : NEWS_MS);
    return () => window.clearTimeout(timer);
  }, [flight, news, next]);

  const metres = (m: number) => heightText(m, locale);
  const sign = (id: PeakId) => ({ name: t.path.peaks[id], height: metres(PEAKS.find((p) => p.id === id)!.height) });
  const tipFor = (id: string, of: Band | null) => t.path.tip(getCountry(id).name[locale], of && t.path.bands[of - 1]);
  const prompt = round.prompts[asked];
  const globeLabel = t.path.globeLabel(prompt.answers.length);

  return (
    <div
      ref={root}
      data-keyboard={keyboard ? (keyboard.visible < TIGHT_ROOM ? "tight" : "") : undefined}
      style={keyboard ? ({ "--keyboard-visible": `${keyboard.visible}px`, "--keyboard-covered": `${keyboard.covered}px` } as CSSProperties) : undefined}
      className="relative flex flex-1 flex-col gap-3 data-keyboard:pb-(--keyboard-covered) data-[keyboard=tight]:-my-2 data-[keyboard=tight]:gap-1.5 sideways:grid sideways:grid-cols-[minmax(0,1fr)_minmax(18.75rem,1.1fr)] sideways:grid-rows-[auto_1fr] sideways:data-[keyboard=tight]:-my-3 sideways:data-[keyboard=tight]:gap-y-0"
    >
      {!flat && (
        <Climb
          ref={climb}
          state={state}
          stage={stage}
          meter={meter}
          metres={metres}
          sign={sign}
          tipFor={tipFor}
          onPeak={pass}
          onArrive={arrive}
          onFail={() => setFlat(true)}
        />
      )}

      {/* Above the keyboard only the question stays, and the balloon over it. */}
      <div className={`relative flex items-stretch justify-between gap-2 in-data-keyboard:hidden ${flat ? FLAT_HEAD : ""} ${SIDE.head}`}>
        <div className={`${PANEL} flex min-w-0 items-center gap-2 px-4 py-2 max-[22rem]:px-3`}>
          <div className="min-w-0">
            <h1 className={`text-[1rem] leading-tight font-semibold md:text-[1.25rem] ${SIDE.title}`}>{title}</h1>
            <p className="text-[0.875rem] text-muted">{over ? t.path.over : t.path.progress(asked + 1, PROMPTS_PER_ROUND)}</p>
          </div>
          <InfoTip label={t.hotcold.about} text={intro} className={`mb-0 ${SIDE.note} ${untouched ? "" : SIDE.tip}`} />
        </div>
        <p className={`${PANEL} flex flex-none flex-col items-end justify-center px-4 py-2 leading-tight max-[22rem]:px-3 ${untouched ? SIDE.zero : ""}`}>
          <span className="text-[0.875rem] text-muted">{t.path.altitude}</span>
          <span ref={meter} className={`text-[1.125rem] font-semibold tabular-nums md:text-[1.5rem] ${SIDE.meter}`}>
            {metres(flight ? altitude(round.answers.slice(0, -1)) : height)}
          </span>
        </p>
      </div>

      {/* A globe to turn while it shows the result; the rest of the time, only room for the scene. */}
      <div
        ref={stage}
        {...(revealing && !flat && { role: "application", "aria-label": `${globeLabel}. ${t.path.globeHint}`, tabIndex: 0 })}
        className={`relative min-h-40 flex-1 ${revealing || flight ? "low:min-h-24" : "low:[@media(height<=38rem)]:min-h-28"} rounded-[1.625rem] in-data-keyboard:min-h-0! ${SIDE.stage} ${over ? SIDE_END.stage : ""} sideways:min-h-0 ${SIDE_STAGE} ${flat ? FLAT_STAGE : ""} ${revealing && !flat ? "cursor-grab touch-none active:cursor-grabbing" : ""}`}
      >
        <p role="status" className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center">
          {news && answered > 0 && (
            <span key={news} className="animate-notice-in rounded-full bg-ink px-4 py-2 text-center text-[0.9375rem] font-semibold text-balance text-paper motion-reduce:animate-none">
              {news}
            </span>
          )}
        </p>
        {flat && (
          <FlatClimb state={state} sign={sign} tipFor={tipFor} onPeak={pass} onArrive={arrive} note={news ? null : t.path.flat} globe={{ label: globeLabel, zoomInLabel: t.globe.zoomIn, zoomOutLabel: t.globe.zoomOut }} />
        )}
        {revealing && !flat && (
          <div className="absolute right-0 bottom-0 flex flex-col gap-1.5">
            <button type="button" className={ZOOM_BUTTON} onClick={() => climb.current?.zoomBy(ZOOM_STEP)} aria-label={t.globe.zoomIn}>
              +
            </button>
            <button type="button" className={ZOOM_BUTTON} onClick={() => climb.current?.zoomBy(1 / ZOOM_STEP)} aria-label={t.globe.zoomOut}>
              −
            </button>
          </div>
        )}
      </div>

      <section
        inert={flight !== null}
        className={`${CARD} transition-[translate,opacity] duration-500 ease-[cubic-bezier(0.3,0.9,0.3,1)] inert:translate-y-[120%] inert:opacity-0 motion-reduce:transition-none sideways:col-start-2 sideways:self-end ${SIDE_LEAVING} ${SIDE.card} ${flat ? FLAT_CARD : ""}`}
      >
        {view === "ask" && (
          <Ask key={prompt.id} locale={locale} round={round} prompt={prompt} intro={untouched ? intro : null} hint={keyboard ? t.path.progress(asked + 1, PROMPTS_PER_ROUND) : t.path.blurbShort} moved={moved} onAnswer={game.answer} />
        )}
        {(revealing || flight) && (
          <Reveal key={prompt.id} locale={locale} round={round} prompt={prompt} band={band} onBand={setPicked} onLook={(id) => setLook({ id })} onFly={fly} />
        )}
        {untouched && !keyboard && beforeFirst}
        {over && <Over locale={locale} round={round} moved={moved} afterHeight={afterHeight} afterAnswers={afterAnswers} />}
      </section>
    </div>
  );
}

/** Focuses the title of a card that opens after a flight, where no field takes the focus. */
function useTitleFocus(moved: boolean) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (moved && document.activeElement === document.body) title.current?.focus({ preventScroll: true });
  }, [moved]);
  return title;
}

function Ask({
  locale,
  round,
  prompt,
  intro,
  hint,
  moved,
  onAnswer,
}: {
  locale: Locale;
  round: PathRound;
  prompt: Prompt;
  /** The rules, before the first answer. */
  intro: string | null;
  /** The line under the field, until there are suggestions. */
  hint: string;
  moved: boolean;
  onAnswer: (countryId: string) => void;
}) {
  const t: Content = CONTENT[locale];
  const title = useTitleFocus(moved);
  // On a touch screen the keyboard would cover the scene before the player reads the question.
  const [typing] = useState(() => moved && window.matchMedia("(pointer: fine)").matches);
  return (
    <>
      <h2 ref={title} tabIndex={-1} className={`${QUESTION} ${SIDE.question}`}>
        {questionText(prompt, locale)}
      </h2>
      {intro && <p className="mt-2 text-[0.9375rem] text-muted max-split:hidden">{intro}</p>}
      <div className="mt-3 sideways:mt-2 sideways:in-data-[keyboard=tight]:mt-1.5">
        <GuessInput
          locale={locale}
          t={{ ...t.guess, label: t.path.answer.label, placeholder: t.path.answer.placeholder, submit: t.path.answer.submit }}
          autoFocus={typing}
          hint={hint}
          onGuess={(country) => {
            if (isUsed(round, country.id)) return t.path.answer.used(country.name[locale]);
            onAnswer(country.id);
            return null;
          }}
        />
      </div>
    </>
  );
}

function Reveal({
  locale,
  round,
  prompt,
  band,
  onBand,
  onLook,
  onFly,
}: {
  locale: Locale;
  round: PathRound;
  prompt: Prompt;
  band: Band;
  onBand: (band: Band) => void;
  onLook: (countryId: string) => void;
  onFly: () => void;
}) {
  const t: Content = CONTENT[locale];
  const last = round.answers[round.answers.length - 1];
  const country = getCountry(last.countryId);
  const name = country.name[locale];
  const gain = altitude(round.answers) - altitude(round.answers.slice(0, -1));
  const inBand = prompt.answers.filter((a) => a.band === band);
  const territory = t.path.territories[prompt.id];
  const why = last.band ? null : whyNot(prompt, country, locale);
  /** What a low screen shows of it, where the whole of a long list is only read aloud. */
  const brief = last.band ? null : whyNot(prompt, country, locale, true);
  const next = useRef<HTMLButtonElement>(null);
  const rest = useRest();
  const result = useId();

  useEffect(() => {
    rest.start();
    next.current?.focus({ preventScroll: true });
  }, [rest]);

  return (
    <>
      <p className={ASKED}>{questionText(prompt, locale)}</p>
      <h2 id={result} className={`${HEADLINE} mt-0.5 flex items-center gap-2 text-[1.375rem] leading-[1.15] md:text-[1.75rem] low:text-[1.25rem]`}>
        <span className={`${SWATCH} size-4`} style={{ background: last.band ? BAND_COLORS[last.band] : WRONG_COLOR }} aria-hidden="true" />
        <span className="min-w-0">{last.band ? t.path.right(name, t.path.bands[last.band - 1]) : t.path.wrong(name)}</span>
      </h2>
      <p className="mt-1 text-[0.9375rem] leading-snug text-muted low:text-[0.875rem]">
        {!last.band &&
          (brief === why ? (
            why
          ) : (
            <>
              <span className="low:sr-only">{why}</span>
              <span aria-hidden="true" className="hidden low:inline">
                {brief}
              </span>
            </>
          ))}{" "}
        {t.path.valid(prompt.answers.length)}
        {territory && <span className="low:[@media(height<=38rem)]:sr-only"> {territory}</span>}
      </p>
      <div role="group" aria-label={t.path.bandsLabel} className={`mt-3 grid grid-cols-5 gap-1.5 low:mt-2 ${NARROW_BANDS.group}`}>
        {ALL_BANDS.map((b) => {
          const count = prompt.answers.filter((a) => a.band === b).length;
          const label = t.path.bands[b - 1];
          return (
            <button
              key={b}
              type="button"
              aria-pressed={b === band}
              aria-label={t.path.band(label, count)}
              onClick={() => onBand(b)}
              className={`flex min-h-11 min-w-0 cursor-pointer flex-col items-center justify-center rounded-2xl border-[1.5px] border-line-strong bg-panel px-1 py-1 leading-tight font-semibold tabular-nums hover:border-ink aria-pressed:border-ink aria-pressed:bg-verdete-soft ${NARROW_BANDS.band}`}
            >
              <span className={`flex items-center gap-1.5 ${NARROW_BANDS.count}`}>
                <span className={`${SWATCH} size-3.5`} style={{ background: BAND_COLORS[b] }} />
                {count}
              </span>
              <span className={`hidden text-[0.75rem] font-normal text-muted min-[35rem]:block ${b === band ? "" : NARROW_BANDS.otherLabel}`}>{label}</span>
            </button>
          );
        })}
      </div>
      {/* On a phone on its side the button stands beside the countries of the band. */}
      <div className="sideways:flex sideways:gap-2">
        {/* The name of the band, for the phones whose buttons have no room for it; on a low one, beside its countries. */}
        <div className="mt-2 low:flex low:items-center low:gap-2 sideways:min-w-0 sideways:flex-1">
          <p className="flex-none text-[0.8125rem] font-semibold text-muted min-[35rem]:hidden">{t.path.bands[band - 1]}</p>
          <ul key={band} aria-label={t.path.bands[band - 1]} className="mt-1 flex min-w-0 gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin] min-[35rem]:mt-0 low:mt-0">
            {inBand.map(({ id }) => (
              <li key={id} className="flex-none">
                <button
                  type="button"
                  onClick={() => onLook(id)}
                  className="min-h-11 cursor-pointer rounded-full border-[1.5px] border-line px-3.5 text-[0.9375rem] font-semibold whitespace-nowrap hover:border-ink"
                >
                  {getCountry(id).name[locale]}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <button
          ref={next}
          type="button"
          // It takes the focus, so the result is read with it.
          aria-describedby={result}
          className={`${BUTTON_PRIMARY} mt-3 w-full low:mt-2 sideways:w-auto sideways:flex-none sideways:px-4`}
          // Enter held down since the answer would skip the result.
          onKeyDown={(e) => e.repeat && e.preventDefault()}
          onClick={(e) => !rest.on(e.timeStamp) && onFly()}
        >
          {gain ? t.path.fly(wholeMetres(gain, locale)) : t.path.goOn}
        </button>
      </div>
    </>
  );
}

function Over({ locale, round, moved, afterHeight, afterAnswers }: { locale: Locale; round: PathRound; moved: boolean } & Pick<GameProps, "afterHeight" | "afterAnswers">) {
  const t: Content = CONTENT[locale];
  const title = useTitleFocus(moved);
  const height = altitude(round.answers);
  const peak = highestPeak(height);
  return (
    <>
      <h2 ref={title} tabIndex={-1} className={`${QUESTION} ${SIDE_END.title}`}>
        {height === SUMMIT_M ? t.path.summit : peak ? t.path.passed(t.path.peaks[peak.id]) : t.path.low}
      </h2>
      <p className={`mt-1 text-[0.9375rem] text-muted ${SIDE_END.missing}`}>
        <span className={SIDE_END.height}>
          <span className="font-semibold text-ink">{heightText(height, locale)}</span> ·{" "}
        </span>
        {height === SUMMIT_M ? t.path.perfect : t.path.missing(wholeMetres(SUMMIT_M - height, locale))}
      </p>
      {afterHeight}
      <ol className="mt-3 divide-y divide-line">
        {round.answers.map(({ countryId, band }, i) => {
          const prompt = round.prompts[i];
          const gain = altitude(round.answers.slice(0, i + 1)) - altitude(round.answers.slice(0, i));
          const best = band === 5 ? null : rarestAnswer(prompt, round);
          return (
            <li key={prompt.id} className="grid grid-cols-[auto_1fr_auto] items-baseline gap-x-2 py-1.5">
              <span className={`${SWATCH} size-3.5 self-center`} style={{ background: band ? BAND_COLORS[band] : WRONG_COLOR }} aria-hidden="true" />
              <span className="font-semibold">{t.path.tip(getCountry(countryId).name[locale], band && t.path.bands[band - 1])}</span>
              <span className="font-semibold tabular-nums">{heightText(gain, locale)}</span>
              <span className="col-span-2 col-start-2 text-[0.8125rem] leading-snug text-muted">
                {questionText(prompt, locale)}
                {best && `. ${t.path.couldBe(getCountry(best.id).name[locale])}`}
              </span>
            </li>
          );
        })}
      </ol>
      {afterAnswers}
    </>
  );
}
