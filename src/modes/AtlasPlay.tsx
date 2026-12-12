"use client";

import { reviewWhen, type Content } from "@/content";
import { capitalAnswer, CHOICE_FACETS, saveAtlasAnswer, type ChoiceFacet } from "@/engine/atlas-play";
import { boxStep, isPracticeOnly } from "@/engine/events";
import type { Card } from "@/engine/leitner";
import { cardKey, type Progress } from "@/engine/progress";
import type { Facet, Locale } from "@/engine/types";
import { flagSrc, getCountry, km } from "@/lib/game-data";
import { newStamp, updateProgress } from "@/lib/store";
import { BoxClimb } from "@/ui/BoxClimb";
import { BUTTON_PRIMARY, BUTTON_QUIET } from "@/ui/styles";

/** An answer given in the atlas, as the panels need it after saving. */
export type AtlasAnswer = { correct: boolean; eventId: string; practiceOnly: boolean };

/** A question opened from the atlas: a tapped country's flag or capital, or a country to find. */
export type AtlasPlay =
  | { kind: "choice"; countryId: string; facet: ChoiceFacet | null; options: string[]; picked: string | null; answer: AtlasAnswer | null }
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

const PANEL = "rounded-[1.25rem] border-2 bg-panel p-5";
const CLOSE =
  "inline-flex size-11 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[1.5rem] leading-none text-muted hover:bg-paper-deep hover:text-ink";

function PanelHead({ title, onClose, t }: { title: string; onClose: () => void; t: Content }) {
  return (
    <div className="-mt-2 -mr-2 flex items-start justify-between gap-2">
      <h2 className="mt-2 font-display text-[1.5rem] leading-[1.15] font-extrabold tracking-[-0.01em]">{title}</h2>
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
  "relative flex cursor-pointer items-center justify-center rounded-xl border-2 bg-panel text-ink enabled:hover:border-ink disabled:cursor-default";

/** Border of an option once answered: the right one in green, a wrong pick in red. */
function optionTone(id: string, play: Extract<AtlasPlay, { kind: "choice" }>): string {
  if (!play.answer) return "border-line-strong";
  if (id === play.countryId) return "border-verdete shadow-[0_0_0_2px_var(--verdete)]";
  if (id === play.picked) return "border-(--error)";
  return "border-line opacity-60";
}

/** A tapped country: pick flag or capital, then choose among four. */
export function ChoicePanel({
  play,
  progress,
  today,
  locale,
  t,
  onChange,
  onClose,
}: {
  play: Extract<AtlasPlay, { kind: "choice" }>;
  progress: Progress;
  today: number;
  locale: Locale;
  t: Content;
  onChange: (play: AtlasPlay) => void;
  onClose: () => void;
}) {
  const country = getCountry(play.countryId);
  const { facet } = play;

  if (!facet) {
    return (
      <section className={`${PANEL} border-line`} aria-label={country.name[locale]}>
        <PanelHead title={country.name[locale]} onClose={onClose} t={t} />
        <p className="mt-1 mb-3 text-muted">{t.atlasPlay.pick}</p>
        <div className="grid gap-2">
          {CHOICE_FACETS.map((f) => (
            <button
              key={f}
              type="button"
              className="flex min-h-12 cursor-pointer flex-col items-start rounded-xl border-[1.5px] border-line-strong bg-panel px-4 py-2 text-left text-ink hover:border-ink"
              onClick={() => onChange({ ...play, facet: f })}
            >
              <span className="font-bold">{t.facets[f]}</span>
              <span className="text-[0.8125rem] text-muted">{stake(progress.cards[cardKey(country.id, f)], today, t)}</span>
            </button>
          ))}
        </div>
      </section>
    );
  }

  const answered = play.answer !== null;
  const other = CHOICE_FACETS.find((f) => f !== facet) as ChoiceFacet;

  return (
    <section
      className={`${PANEL} ${play.answer?.correct ? "border-verdete" : "border-line"}`}
      aria-label={`${country.name[locale]} · ${t.facets[facet]}`}
    >
      <PanelHead title={country.name[locale]} onClose={onClose} t={t} />
      <p className="mt-1 font-bold">{t.atlasPlay.ask[facet]}</p>
      {!answered && (
        <p className="mb-3 text-[0.8125rem] text-muted">
          {t.facets[facet]} · {stake(progress.cards[cardKey(country.id, facet)], today, t)}
        </p>
      )}
      <ul
        className={`mt-3 grid gap-2 ${facet === "flag" ? "grid-cols-2" : "grid-cols-1"}`}
        aria-label={t.atlasPlay.choicesLabel}
      >
        {play.options.map((id, i) => {
          const option = getCountry(id);
          return (
            <li key={id}>
              <button
                type="button"
                className={`${OPTION} ${optionTone(id, play)} w-full ${facet === "flag" ? "aspect-[4/3] overflow-hidden p-1.5" : "min-h-12 px-4 py-2 font-semibold"}`}
                disabled={answered}
                aria-pressed={play.picked === id}
                onClick={() => {
                  const answer = answerInAtlas(progress, play.countryId, facet, id === play.countryId, today);
                  onChange({ ...play, picked: id, answer });
                }}
              >
                {facet === "flag" ? (
                  // eslint-disable-next-line @next/next/no-img-element -- static SVG flags
                  <img
                    src={flagSrc(option)}
                    alt={answered ? t.flag.altFull(option.name[locale]) : t.atlasPlay.flagOption(i + 1)}
                    className="block h-full w-full object-contain select-none"
                    draggable={false}
                  />
                ) : (
                  capitalAnswer(option, locale)
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {play.answer && (
        <div aria-live="polite">
          <h3 className="mt-4 font-display text-[1.375rem] font-extrabold">
            {play.answer.correct
              ? t.atlasPlay.right
              : facet === "flag"
                ? t.atlasPlay.wrongFlag
                : t.atlasPlay.wrongCapital(capitalAnswer(country, locale))}
          </h3>
          <Outcome progress={progress} countryId={country.id} facet={facet} answer={play.answer} today={today} t={t} />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={BUTTON_PRIMARY} autoFocus onClick={() => onChange({ ...play, facet: other, picked: null, answer: null })}>
              {t.atlasPlay.otherFacet(t.facets[other].toLowerCase())}
            </button>
            <button type="button" className={BUTTON_QUIET} onClick={onClose}>
              {t.atlasPlay.close}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/** "Find on the globe": the question, then how close the tap was. */
export function FindPanel({
  play,
  progress,
  today,
  locale,
  t,
  onDontKnow,
  onNext,
  onClose,
}: {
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
  return (
    <section
      className={`${PANEL} ${play.answer?.correct ? "border-verdete" : "border-line"}`}
      aria-label={t.atlasPlay.findAsk(country.name[locale])}
    >
      <PanelHead title={t.atlasPlay.findAsk(country.name[locale])} onClose={onClose} t={t} />
      {play.answer ? (
        <div aria-live="polite">
          <h3 className="mt-2 font-display text-[1.375rem] font-extrabold">
            {play.answer.correct ? t.atlasPlay.right : t.atlasPlay.wrongFind(country.name[locale])}
          </h3>
          {!play.answer.correct && play.picked && (
            <p className="text-muted">
              {t.atlasPlay.tappedGuess(getCountry(play.picked).name[locale], formatKm(km(play.picked, country.id), locale))}
            </p>
          )}
          <Outcome progress={progress} countryId={country.id} facet="location" answer={play.answer} today={today} t={t} />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={BUTTON_PRIMARY} autoFocus onClick={onNext}>
              {t.atlasPlay.nextFind}
            </button>
            <button type="button" className={BUTTON_QUIET} onClick={onClose}>
              {t.atlasPlay.close}
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-1 text-muted">{t.atlasPlay.findHint}</p>
          <p className="mt-1 text-[0.8125rem] text-muted">
            {t.facets.location} · {stake(card, today, t)}
          </p>
          <button type="button" className={`${BUTTON_QUIET} mt-3 w-full`} onClick={onDontKnow}>
            {t.atlasPlay.dontKnow}
          </button>
        </>
      )}
    </section>
  );
}
