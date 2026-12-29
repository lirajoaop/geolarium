"use client";

import type { Ref } from "react";
import { reviewWhen, type Content } from "@/content";
import { saveAtlasAnswer } from "@/engine/atlas-play";
import { boxStep, isPracticeOnly } from "@/engine/events";
import type { Card } from "@/engine/leitner";
import { cardKey, type Progress } from "@/engine/progress";
import type { Facet, Locale } from "@/engine/types";
import { km } from "@/lib/distances";
import { flagSrc, getCountry } from "@/lib/game-data";
import { newStamp, updateProgress } from "@/lib/store";
import { BoxClimb } from "@/ui/BoxClimb";
import { BUTTON_PRIMARY, BUTTON_QUIET, GLASS } from "@/ui/styles";

/** An answer given in the atlas, as the panels need it after saving. */
export type AtlasAnswer = { correct: boolean; eventId: string; practiceOnly: boolean };

/** A question opened from the atlas: a tapped country's flag, or a country to find. */
export type AtlasPlay =
  | { kind: "flag"; countryId: string; options: string[]; picked: string | null; answer: AtlasAnswer | null }
  | { kind: "find"; countryId: string; picked: string | null; answer: AtlasAnswer | null };

/** Saves an atlas answer and tells whether it was only practice. */
export function answerInAtlas(progress: Progress, countryId: string, facet: Facet, correct: boolean, today: number): AtlasAnswer {
  const practiceOnly = isPracticeOnly(progress.cards[cardKey(countryId, facet)], "atlas", today);
  const stamp = newStamp();
  updateProgress((p) => saveAtlasAnswer(p, countryId, facet, correct, today, stamp));
  return { correct, eventId: stamp.id, practiceOnly };
}

/** Distance in the locale's format; null when the countries touch. */
const formatKm = (d: number, locale: Locale) => (d === 0 ? null : new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en").format(d));

/** What an answer on this card would do: enter box 1, move the box, or only practise. */
function stake(card: Card | undefined, today: number, t: Content): string {
  if (!card) return t.atlasPlay.stakeNew;
  if (isPracticeOnly(card, "atlas", today)) return t.atlasPlay.stakePractice(card.box, reviewWhen(t, card.due - today));
  return t.atlasPlay.stakeDue(card.box);
}

const PANEL = `${GLASS} p-4 md:p-5`;
const CLOSE =
  "inline-flex size-11 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[1.5rem] leading-none text-muted hover:bg-paper-deep hover:text-ink";

function PanelHead({ title, onClose, t }: { title: string; onClose: () => void; t: Content }) {
  return (
    <div className="-mt-2 -mr-2 flex items-start justify-between gap-2">
      <h2 className="mt-2 font-display text-[1.25rem] leading-[1.15] font-semibold tracking-[-0.02em] md:text-[1.5rem]">{title}</h2>
      <button type="button" className={CLOSE} aria-label={t.atlasPlay.close} onClick={onClose}>
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}

/** How the answer moved the card, under "right" or "wrong". */
function Outcome({
  progress,
  countryId,
  facet,
  answer,
  today,
  t,
}: {
  progress: Progress;
  countryId: string;
  facet: Facet;
  answer: AtlasAnswer;
  today: number;
  t: Content;
}) {
  const card = progress.cards[cardKey(countryId, facet)];
  const box = card?.box ?? 1;
  if (answer.practiceOnly) {
    return (
      <p className="mt-2 text-muted">
        {answer.correct
          ? t.atlasPlay.practiceRight(box, reviewWhen(t, (card?.due ?? today + 1) - today))
          : t.atlasPlay.practiceWrong(box)}
      </p>
    );
  }
  const step = boxStep(progress.events, countryId, facet, answer.eventId);
  if (!answer.correct) {
    return <p className="mt-2 text-muted">{step?.from === 0 ? t.climb.label(0, 1) : t.practice.reset}</p>;
  }
  if (step && step.to > step.from) return <BoxClimb step={step} t={t.climb} />;
  return <p className="mt-2 text-muted">{t.practice.moved(box)}</p>;
}

const OPTION =
  "relative flex cursor-pointer items-center justify-center rounded-2xl border-2 bg-panel text-ink enabled:hover:border-ink disabled:cursor-default";

/** Border of an option once answered: the right one in green, a wrong pick in red. */
function optionTone(id: string, play: Extract<AtlasPlay, { kind: "flag" }>): string {
  if (!play.answer) return "border-line-strong";
  if (id === play.countryId) return "border-verdete shadow-[0_0_0_2px_var(--verdete)]";
  if (id === play.picked) return "border-error";
  return "border-line opacity-60";
}

/** A tapped country: which of four flags is its own. */
export function FlagPanel({
  ref,
  play,
  progress,
  today,
  locale,
  t,
  onChange,
  onClose,
}: {
  /** Takes the focus when the question opens. */
  ref: Ref<HTMLElement>;
  play: Extract<AtlasPlay, { kind: "flag" }>;
  progress: Progress;
  today: number;
  locale: Locale;
  t: Content;
  onChange: (play: AtlasPlay) => void;
  onClose: () => void;
}) {
  const country = getCountry(play.countryId);
  const answered = play.answer !== null;

  return (
    <section
      ref={ref}
      tabIndex={-1}
      className={`${PANEL} scroll-mt-4`}
      aria-label={`${country.name[locale]} · ${t.facets.flag}`}
    >
      <PanelHead title={country.name[locale]} onClose={onClose} t={t} />
      <p className="mt-1 font-semibold">{t.atlasPlay.ask}</p>
      {!answered && (
        <p className="text-[0.8125rem] text-muted">
          {t.facets.flag} · {stake(progress.cards[cardKey(country.id, "flag")], today, t)}
        </p>
      )}
      <ul className="mt-3 grid grid-cols-2 gap-2" aria-label={t.atlasPlay.choicesLabel}>
        {play.options.map((id, i) => {
          const option = getCountry(id);
          return (
            <li key={id}>
              <button
                type="button"
                className={`${OPTION} ${optionTone(id, play)} aspect-[4/3] w-full overflow-hidden p-1.5`}
                disabled={answered}
                aria-pressed={play.picked === id}
                onClick={() => {
                  const answer = answerInAtlas(progress, play.countryId, "flag", id === play.countryId, today);
                  onChange({ ...play, picked: id, answer });
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- static SVG flags */}
                <img
                  src={flagSrc(option)}
                  alt={answered ? t.flag.altFull(option.name[locale]) : t.atlasPlay.flagOption(i + 1)}
                  className="block h-full w-full object-contain select-none"
                  draggable={false}
                />
              </button>
            </li>
          );
        })}
      </ul>

      {play.answer && (
        <div aria-live="polite">
          <h3 className="mt-4 font-display text-[1.375rem] font-semibold">
            {play.answer.correct ? t.atlasPlay.right : t.atlasPlay.wrongFlag}
          </h3>
          <Outcome progress={progress} countryId={country.id} facet="flag" answer={play.answer} today={today} t={t} />
          <button type="button" className={`${BUTTON_PRIMARY} mt-3`} data-next="" onClick={onClose}>
            {t.atlasPlay.close}
          </button>
        </div>
      )}
    </section>
  );
}

/** "Find on the globe": the question, then how close the tap was. */
export function FindPanel({
  ref,
  play,
  progress,
  today,
  locale,
  t,
  onDontKnow,
  onNext,
  onClose,
}: {
  /** Takes the focus when the question opens. */
  ref: Ref<HTMLElement>;
  play: Extract<AtlasPlay, { kind: "find" }>;
  progress: Progress;
  today: number;
  locale: Locale;
  t: Content;
  onDontKnow: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const country = getCountry(play.countryId);
  const card = progress.cards[cardKey(country.id, "location")];
  /** A miss names the country, so it takes the place of the question. */
  const missed = play.answer && !play.answer.correct ? t.atlasPlay.wrongFind(country.name[locale]) : null;
  return (
    <section
      ref={ref}
      tabIndex={-1}
      className={`${PANEL} scroll-mt-4`}
      aria-label={t.atlasPlay.findAsk(country.name[locale])}
    >
      <PanelHead title={missed ?? t.atlasPlay.findAsk(country.name[locale])} onClose={onClose} t={t} />
      {play.answer ? (
        <div aria-live="polite">
          {/* For screen readers when the title already shows it. */}
          <h3 className={missed ? "sr-only" : "mt-2 font-display text-[1.375rem] font-semibold"}>{missed ?? t.atlasPlay.right}</h3>
          {!play.answer.correct && play.picked && (
            <p className="mt-1 text-muted">
              {t.atlasPlay.tappedGuess(getCountry(play.picked).name[locale], formatKm(km(play.picked, country.id), locale))}
            </p>
          )}
          <Outcome progress={progress} countryId={country.id} facet="location" answer={play.answer} today={today} t={t} />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={BUTTON_PRIMARY} data-next="" onClick={onNext}>
              {t.atlasPlay.nextFind}
            </button>
            <button type="button" className={BUTTON_QUIET} onClick={onClose}>
              {t.atlasPlay.close}
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-1 text-muted max-split:sr-only">{t.atlasPlay.findHint}</p>
          {/* Side by side on a phone, so the globe and the question fit the screen. */}
          <div className="mt-2 flex items-center gap-3 split:mt-1 split:block">
            <p className="min-w-0 flex-1 text-[0.8125rem] text-muted">
              {t.facets.location} · {stake(card, today, t)}
            </p>
            <button type="button" className={`${BUTTON_QUIET} flex-none split:mt-3 split:w-full`} onClick={onDontKnow}>
              {t.atlasPlay.dontKnow}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
