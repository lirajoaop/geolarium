"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { use, useMemo, useState } from "react";
import { browser } from "react-dom";
import { CONTENT, reviewWhen, ROUTES, type Content } from "@/content";
import { heat } from "@/engine/distance";
import { MASTERED_BOX } from "@/engine/leitner";
import { cardKey } from "@/engine/progress";
import { nextReview, saveTrainingAnswer, TRAINABLE_FACETS, trainingQueue, type TrainingItem } from "@/engine/training";
import type { Locale } from "@/engine/types";
import type { GlobeDot } from "@/globe/Globe";
import { heatColor } from "@/globe/palette";
import { useToday } from "@/lib/daily-round";
import { countryByNumeric, flagSrc, getCountry, km, lngLat, needsDot, zoomToFit } from "@/lib/game-data";
import { updateProgress, useProgress } from "@/lib/store";
import { CountryCard } from "@/ui/CountryCard";
import { GuessInput } from "@/ui/GuessInput";

const Globe = dynamic(() => import("@/globe/Globe"), {
  ssr: false,
  loading: () => <div className="globe globe-loading" />,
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
  const today = useToday();
  const progress = useProgress();
  const [answers, setAnswers] = useState<boolean[]>([]);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const cards = progress?.cards ?? {};
  const queue = trainingQueue(cards, today, TRAINABLE_FACETS);
  const item = feedback?.item ?? queue[0];
  const total = answers.length + queue.length;

  function answer(guess: string | null) {
    if (!item) return;
    const correct = guess === item.countryId;
    setFeedback({ item, guess, correct });
    setAnswers((a) => [...a, correct]);
    updateProgress((p) => saveTrainingAnswer(p, item, correct, today));
  }

  if (!item) {
    const next = nextReview(cards, today, TRAINABLE_FACETS);
    const right = answers.filter(Boolean).length;
    return (
      <section className="practice-end" aria-live="polite">
        <h2 className="result-title">{answers.length ? t.practice.doneTitle : t.practice.emptyTitle}</h2>
        {answers.length > 0 && <p className="result-meta">{t.practice.doneScore(right, answers.length)}</p>}
        <p>{next ? t.practice.nextReview(reviewWhen(t, next.day - today), next.count) : t.practice.emptyNew}</p>
        <div className="result-actions">
          <Link href={ROUTES[locale].atlas} className="button-primary">
            {t.practice.toAtlas}
          </Link>
          <Link href={ROUTES[locale].lobby} className="button-quiet">
            {t.practice.toLobby}
          </Link>
        </div>
      </section>
    );
  }

  const country = getCountry(item.countryId);
  const box = feedback ? (cards[cardKey(item.countryId, item.facet)]?.box ?? 1) : item.box;
  const done = answers.length + (feedback ? 0 : 1);

  return (
    <div className="mode-layout">
      <div className="mode-stage">
        {item.facet === "flag" ? (
          <figure className="flag-frame practice-flag">
            {/* eslint-disable-next-line @next/next/no-img-element -- static SVG flags */}
            <img
              src={flagSrc(country)}
              alt={feedback ? t.flag.altFull(country.name[locale]) : t.practice.flagAlt}
              className="flag-image"
              draggable={false}
            />
          </figure>
        ) : (
          <LocationQuestion item={item} feedback={feedback} locale={locale} t={t} />
        )}
      </div>

      <div className="mode-panel">
        {answers.length === 0 && !feedback && <p className="mode-intro">{t.practice.intro}</p>}
        <p className="practice-meta">
          <span>{t.practice.progress(done, total)}</span>
          <span className={`practice-box${box >= MASTERED_BOX ? " is-mastered" : ""}`}>
            {t.facets[item.facet]} · {t.practice.boxLabel(box)}
          </span>
        </p>
        <h2 className="practice-ask">{t.practice.ask[item.facet]}</h2>

        {feedback ? (
          <>
            <section className={`result-panel ${feedback.correct ? "is-won" : "is-lost"}`} aria-live="polite">
              <h3 className="result-title">{feedback.correct ? t.practice.right : t.practice.wrong(country.name[locale])}</h3>
              {!feedback.correct && feedback.guess && (
                <p className="result-meta">{t.practice.guessed(getCountry(feedback.guess).name[locale])}</p>
              )}
              <p className="result-meta">{feedback.correct ? t.practice.moved(box) : t.practice.reset}</p>
              <div className="result-actions">
                <button type="button" className="button-primary" autoFocus onClick={() => setFeedback(null)}>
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
            <button type="button" className="button-quiet give-up" onClick={() => answer(null)}>
              {t.practice.dontKnow}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
