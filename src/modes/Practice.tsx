"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { use, useMemo, useState } from "react";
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
import { countryByNumeric, flagSrc, getCountry, km, lngLat, needsDot, zoomToFit } from "@/lib/game-data";
import { newStamp, updateProgress, useProgress } from "@/lib/store";
import { useToday } from "@/lib/today";
import { CountryCard } from "@/ui/CountryCard";
import { GuessInput } from "@/ui/GuessInput";
import { BUTTON_PRIMARY, BUTTON_QUIET, TEXT_LINK } from "@/ui/styles";

const Globe = dynamic(() => import("@/globe/Globe"), {
  ssr: false,
  loading: () => (
    <div className="relative mx-auto aspect-square w-full max-w-[70dvh] max-h-[70dvh] rounded-full bg-ocean pointer-coarse:max-h-[48dvh]" />
  ),
});

const TARGET_COLOR = "var(--verdete)";
/** Enough zoom to make a small country visible while keeping its neighbours in view. */
const MAX_ZOOM = 3;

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
      <section className="grid max-w-[36rem] gap-3 rounded-[1.25rem] border-2 border-line bg-panel p-5" aria-live="polite">
        <h2 className="text-[1.75rem] font-extrabold">{answers.length ? t.practice.doneTitle : t.practice.emptyTitle}</h2>
        {answers.length > 0 && <p className="text-muted">{t.practice.doneScore(right, answers.length)}</p>}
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
  const step = feedback && progress ? boxStep(progress.events, item.countryId, item.facet) : null;

  return (
    <div className="grid grid-cols-1 gap-5 split:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] split:items-start">
      <div className="split:sticky split:top-4">
        {item.facet === "flag" ? (
          <figure className="relative mx-auto max-w-[26rem] overflow-hidden rounded-xl border-2 border-ink">
            {/* eslint-disable-next-line @next/next/no-img-element -- static SVG flags */}
            <img
              src={flagSrc(country)}
              alt={feedback ? t.flag.altFull(country.name[locale]) : t.practice.flagAlt}
              className="block h-auto w-full object-contain select-none"
              draggable={false}
            />
          </figure>
        ) : (
          <LocationQuestion item={item} feedback={feedback} locale={locale} t={t} />
        )}
      </div>

      <div>
        {answers.length === 0 && !feedback && <p className="mb-3 text-muted">{t.practice.intro}</p>}
        <p className="flex justify-between gap-4 text-[0.9375rem] text-muted tabular-nums">
          <span>{t.practice.progress(done, total)}</span>
          <span className={`font-bold ${box >= MASTERED_BOX ? "text-verdete" : ""}`}>
            {t.facets[item.facet]} · {t.practice.boxLabel(box)}
          </span>
        </p>
        <h2 className="mt-1 mb-3 text-[1.375rem] leading-[1.2] font-extrabold">{t.practice.ask[item.facet]}</h2>

        {feedback ? (
          <>
            <section
              className={`rounded-[1.25rem] border-2 bg-panel p-5 ${feedback.correct ? "border-verdete" : "border-line"}`}
              aria-live="polite"
            >
              <h3 className="font-display text-[1.75rem] font-extrabold tracking-[-0.01em]">
                {feedback.correct ? t.practice.right : t.practice.wrong(country.name[locale])}
              </h3>
              {!feedback.correct && feedback.guess && (
                <p className="text-muted">{t.practice.guessed(getCountry(feedback.guess).name[locale])}</p>
              )}
              {feedback.correct && step && step.to > step.from ? (
                <BoxClimb step={step} t={t.climb} />
              ) : feedback.correct ? (
                <p className="text-muted">{t.practice.moved(box)}</p>
              ) : (
                <p className="text-muted">{t.practice.reset}</p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={BUTTON_PRIMARY} autoFocus onClick={moveOn}>
                  {queue.length ? t.practice.next : t.practice.finish}
                </button>
              </div>
            </section>
            {!feedback.correct && <CountryCard country={country} locale={locale} t={t} />}
          </>
        ) : (
          <>
            <GuessInput
              key={`${item.countryId}:${item.facet}`}
              locale={locale}
              t={t.guess}
              autoFocus={answers.length > 0}
              onGuess={(guessed) => {
                answer(guessed.id);
                return null;
              }}
            />
            <button type="button" className={`${BUTTON_QUIET} mt-4 w-full`} onClick={() => answer(null)}>
              {t.practice.dontKnow}
            </button>
          </>
        )}

        <p className="mt-6 border-t border-line pt-4 text-[0.9375rem] text-muted">
          {t.practice.freeNote}{" "}
          <Link href={ROUTES[locale].free} className={TEXT_LINK}>
            {t.practice.free}
          </Link>
        </p>
      </div>
    </div>
  );
}
