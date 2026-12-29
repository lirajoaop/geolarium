"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { use, useMemo, useRef, useState } from "react";
import { browser } from "react-dom";
import { CONTENT, reviewWhen, ROUTES, type Content } from "@/content";
import { heat } from "@/engine/distance";
import { MASTERED_BOX } from "@/engine/leitner";
import { cardKey } from "@/engine/progress";
import { BoxClimb } from "@/ui/BoxClimb";
import { boxStep } from "@/engine/events";
import { nextReview, saveTrainingAnswer, TRAINABLE_FACETS, trainingQueue, type TrainingItem } from "@/engine/training";
import type { Locale } from "@/engine/types";
import type { GlobeDot } from "@/globe/Globe";
import { heatColor } from "@/globe/palette";
import { loadGlobe } from "@/globe/load";
import { GLOBE_LOADING } from "@/globe/styles";
import { km } from "@/lib/distances";
import { countryByNumeric, flagSrc, getCountry, lngLat, needsDot, zoomToFit } from "@/lib/game-data";
import { useKeyboardAlign, useKeyboardRoom, useMomentAlign } from "@/lib/use-keyboard-room";
import { newStamp, updateProgress, useProgress } from "@/lib/store";
import { useToday } from "@/lib/today";
import { CountryCard } from "@/ui/CountryCard";
import { GuessInput } from "@/ui/GuessInput";
import { BUTTON_PRIMARY, BUTTON_QUIET, GLASS, HEADLINE, TEXT_LINK } from "@/ui/styles";
import { UnlockNotice } from "@/ui/UnlockNotice";

const Globe = dynamic(loadGlobe, {
  ssr: false,
  loading: () => <div className={GLOBE_LOADING} />,
});

const TARGET_COLOR = "var(--orb-known)";
/** Enough zoom to make a small country visible while keeping its neighbours in view. */
const MAX_ZOOM = 3;

/**
 * On a phone the picture takes the height the panel leaves (--stage), so a question fits the screen
 * with nothing to scroll. Without a keyboard the header, the title and the menu bar count too.
 */
const STAGE_HEIGHT = { closed: "calc(100svh - 29.25rem)", keyboard: "calc(var(--keyboard-visible) - 14.25rem)" };
const STAGE_MOTION = "mx-auto transition-[width] duration-320 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none";

/** The answer just given, shown until the player moves on. */
type Feedback = { item: TrainingItem; guess: string | null; correct: boolean };

function LocationQuestion({ item, feedback, locale, t }: { item: TrainingItem; feedback: Feedback | null; locale: Locale; t: Content }) {
  const guess = feedback?.guess && !feedback.correct ? feedback.guess : null;
  const focus = useMemo(() => {
    const target = getCountry(item.countryId);
    return { lnglat: lngLat(target), zoom: zoomToFit(target, MAX_ZOOM) };
  }, [item.countryId]);
  const { fills, dots } = useMemo(() => {
    const target = getCountry(item.countryId);
    const fills = new Map<string, string>([[target.numeric, TARGET_COLOR]]);
    const dots: GlobeDot[] = needsDot(target) ? [{ lnglat: lngLat(target), color: TARGET_COLOR, numeric: target.numeric }] : [];
    if (guess) {
      const guessed = getCountry(guess);
      const d = km(guess, item.countryId);
      const color = heatColor(d === 0 ? 1 : heat(d));
      fills.set(guessed.numeric, color);
      if (needsDot(guessed)) dots.push({ lnglat: lngLat(guessed), color, numeric: guessed.numeric });
    }
    return { fills, dots };
  }, [item.countryId, guess]);

  return (
    <Globe
      fills={fills}
      dots={dots}
      focus={focus}
      label={feedback ? t.practice.globeAnswer(getCountry(item.countryId).name[locale]) : t.practice.globeLabel}
      // Naming countries on tap would give the answer away until it is revealed.
      nameOf={(numeric) => (feedback ? (countryByNumeric.get(numeric)?.name[locale] ?? null) : null)}
      zoomInLabel={t.globe.zoomIn}
      zoomOutLabel={t.globe.zoomOut}
    />
  );
}

/** Spaced-repetition practice of the cards due today, one question at a time. */
export default function Practice({ locale }: { locale: Locale }) {
  use(browser("Practice reads the Leitner cards saved in this browser and today's date."));
  const t = CONTENT[locale];
  const now = useToday();
  const [today, setToday] = useState(now);
  const progress = useProgress();
  const [answers, setAnswers] = useState<boolean[]>([]);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const boardRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const keyboard = useKeyboardRoom(boardRef);
  useKeyboardAlign(stageRef, keyboard !== null);
  useMomentAlign(stageRef, answers.length * 2 - (feedback ? 1 : 0));

  const cards = progress?.cards ?? {};
  const queue = trainingQueue(cards, today, TRAINABLE_FACETS);
  const item = feedback?.item ?? queue[0];
  const total = answers.length + queue.length;
  // The day turns over between questions: a new day reorders the queue, which would swap the one being answered.
  if (!item && today !== now) setToday(now);

  function answer(guess: string | null) {
    if (!item) return;
    const correct = guess === item.countryId;
    setFeedback({ item, guess, correct });
    setAnswers((a) => [...a, correct]);
    updateProgress((p) => saveTrainingAnswer(p, item, correct, now, newStamp()));
  }

  function moveOn() {
    setFeedback(null);
    setToday(now);
  }

  if (!item) {
    const next = nextReview(cards, today, TRAINABLE_FACETS);
    const right = answers.filter(Boolean).length;
    return (
      <section className={`${GLASS} grid max-w-[36rem] gap-3 p-6 md:p-8`} aria-live="polite">
        <h2 className={`${HEADLINE} text-[2rem] leading-[1.04]`}>{answers.length ? t.practice.doneTitle : t.practice.emptyTitle}</h2>
        {answers.length > 0 && <p className="text-muted">{t.practice.doneScore(right, answers.length)}</p>}
        <UnlockNotice locale={locale} />
        <p>{next ? t.practice.nextReview(reviewWhen(t, next.day - today), next.count) : t.practice.emptyNew}</p>
        <p className="text-muted">{t.practice.freeNote}</p>
        <div className="flex flex-wrap gap-2">
          <Link href={ROUTES[locale].free} className={BUTTON_PRIMARY}>
            {t.practice.free}
          </Link>
          <Link href={ROUTES[locale].atlas} className={BUTTON_QUIET}>
            {t.practice.toAtlas}
          </Link>
          <Link href={ROUTES[locale].lobby} className={BUTTON_QUIET}>
            {t.practice.toLobby}
          </Link>
        </div>
      </section>
    );
  }

  const country = getCountry(item.countryId);
  const box = feedback ? (cards[cardKey(item.countryId, item.facet)]?.box ?? 1) : item.box;
  const done = answers.length + (feedback ? 0 : 1);
  const nextLabel = queue.length ? t.practice.next : t.practice.finish;
  const step = feedback && progress ? boxStep(progress.events, item.countryId, item.facet) : null;

  return (
    <div
      ref={boardRef}
      className="grid grid-cols-1 gap-5 max-split:data-keyboard:gap-3 max-split:data-keyboard:pb-(--keyboard-covered) split:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] split:items-start"
      data-keyboard={keyboard ? "" : undefined}
      style={
        {
          "--stage-min": keyboard ? "6rem" : "9rem",
          "--stage": keyboard ? STAGE_HEIGHT.keyboard : STAGE_HEIGHT.closed,
          ...(keyboard && { "--keyboard-visible": `${keyboard.visible}px`, "--keyboard-covered": `${keyboard.covered}px` }),
        } as React.CSSProperties
      }
    >
      <div ref={stageRef} className="split:sticky split:top-4">
        {item.facet === "flag" ? (
          <figure
            className={`${STAGE_MOTION} relative w-full max-w-[26rem] overflow-hidden rounded-[1.625rem] border-[5px] border-stamp-paper shadow-glass max-split:w-[min(100%,max(var(--stage-min),calc(var(--stage)*4/3)))]`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- static SVG flags */}
            <img
              src={flagSrc(country)}
              alt={feedback ? t.flag.altFull(country.name[locale]) : t.practice.flagAlt}
              className="block h-auto w-full object-contain select-none"
              draggable={false}
            />
          </figure>
        ) : (
          <div className={`${STAGE_MOTION} max-split:w-[min(100%,max(var(--stage-min),var(--stage)))]`}>
            <LocationQuestion item={item} feedback={feedback} locale={locale} t={t} />
          </div>
        )}
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-4">
        <div className={`${GLASS} p-4 md:p-5`}>
          {/* On a phone the intro waits in a tip by the title. */}
          {answers.length === 0 && !feedback && <p className="mb-3 text-muted max-split:hidden">{t.practice.intro}</p>}
          <p className="flex justify-between gap-4 text-[0.9375rem] text-muted tabular-nums max-split:in-data-keyboard:mb-2">
            <span>{t.practice.progress(done, total)}</span>
            <span className={`font-semibold ${box >= MASTERED_BOX ? "text-verdete" : ""}`}>
              {t.facets[item.facet]} · {t.practice.boxLabel(box)}
            </span>
          </p>
          {/* The picture asks by itself while the keyboard takes half the screen; screen readers still get the question. */}
          <h2 className="mt-1 mb-3 text-[1.5rem] leading-[1.15] font-semibold max-split:in-data-keyboard:sr-only">{t.practice.ask[item.facet]}</h2>

          {feedback && !feedback.correct ? (
            <section className="border-t border-line pt-4" aria-live="polite">
              <h3 className="font-display text-[1.75rem] font-semibold tracking-[-0.02em]">
                {t.practice.wrong(country.name[locale])}
              </h3>
              {feedback.guess && (
                <p className="text-muted">{t.practice.guessed(getCountry(feedback.guess).name[locale])}</p>
              )}
              <p className="text-muted">{t.practice.reset}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={BUTTON_PRIMARY} autoFocus onClick={moveOn}>
                  {nextLabel}
                </button>
              </div>
            </section>
          ) : (
            // A right answer shows in the same place, one Enter away from the next question.
            <GuessInput
              locale={locale}
              t={t.guess}
              autoFocus={answers.length > 0}
              onGuess={(guessed) => {
                answer(guessed.id);
                return null;
              }}
              done={
                feedback && {
                  answer: country.name[locale],
                  status: (
                    <>
                      {t.practice.right} <span className="sr-only">{t.practice.moved(box)}</span>
                    </>
                  ),
                  next: nextLabel,
                  onNext: moveOn,
                }
              }
              under={
                !feedback ? (
                  <button type="button" className={`${BUTTON_QUIET} w-full`} onClick={() => answer(null)}>
                    {t.practice.dontKnow}
                  </button>
                ) : step && step.to > step.from ? (
                  <div className="*:mt-0">
                    <BoxClimb step={step} t={t.climb} />
                  </div>
                ) : (
                  <p className="text-muted">{t.practice.moved(box)}</p>
                )
              }
            />
          )}
        </div>
        {feedback && !feedback.correct && <CountryCard country={country} locale={locale} t={t} />}

        <p className="px-1 text-[0.9375rem] text-muted">
          {t.practice.freeNote}{" "}
          <Link href={ROUTES[locale].free} className={`${TEXT_LINK} inline-block`}>
            {t.practice.free}
          </Link>
        </p>
      </div>
    </div>
  );
}
