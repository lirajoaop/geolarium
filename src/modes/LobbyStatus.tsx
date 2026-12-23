"use client";

import { use } from "react";
import { browser } from "react-dom";
import { CONTENT, type PlayableMode } from "@/content";
import { challengeNumber, DAILY_TIME_ZONE } from "@/engine/daily";
import { atlasTotals } from "@/engine/atlas";
import { bestStreak, currentStreak, modeStats } from "@/engine/progress";
import { TRAINABLE_FACETS, trainingQueue } from "@/engine/training";
import type { Locale } from "@/engine/types";
import { countryIds } from "@/lib/game-data";
import { useProfile } from "@/lib/profile";
import { standingOf, titleName } from "@/lib/standing";
import { useProgress } from "@/lib/store";
import { useToday } from "@/lib/today";
import { CARD_CTA, CARD_CTA_QUIET } from "@/ui/styles";

const BROWSER_ONLY = "Depends on today's date and progress saved in this browser.";
const PLAYABLE: PlayableMode[] = ["hotcold", "flag"];

export function TodayLine({ locale }: { locale: Locale }) {
  use(browser(BROWSER_ONLY));
  const day = useToday();
  const date = new Intl.DateTimeFormat(CONTENT[locale].htmlLang, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: DAILY_TIME_ZONE,
  }).format(new Date());
  return <>{CONTENT[locale].today(challengeNumber(day), date)}</>;
}

/** The call to action of a mode card, which reflects today's round. */
export function ModeStatus({ locale, mode }: { locale: Locale; mode: PlayableMode }) {
  use(browser(BROWSER_ONLY));
  const t = CONTENT[locale].card;
  const day = useToday();
  const progress = useProgress();
  if (!progress) return <span className={CARD_CTA}>{t.play}</span>;
  const round = progress.daily[mode][day];
  const stats = modeStats(progress, mode);
  const cta = !round || round.guesses.length === 0
    ? t.play
    : round.status === "won"
      ? t.won(round.guesses.length)
      : round.status === "lost"
        ? t.lost
        : t.resume(round.guesses.length);
  return (
    <>
      <span className={`${CARD_CTA} ${round?.status === "won" ? "before:content-['✓_']" : ""}`}>{cta}</span>
      <span className="text-[0.875rem] text-muted">{t.stats(stats.won, stats.played)}</span>
    </>
  );
}

export function StreakBox({ locale }: { locale: Locale }) {
  use(browser(BROWSER_ONLY));
  const t = CONTENT[locale].streak;
  const day = useToday();
  const progress = useProgress();
  if (!progress) return null;
  const current = currentStreak(progress, PLAYABLE, day);
  const best = bestStreak(progress, PLAYABLE);
  const perfect = currentStreak(progress, PLAYABLE, day, "perfect");
  return (
    <section
      className="mt-6 grid grid-cols-[1fr_auto] items-center gap-x-4 rounded-[1.25rem] bg-verdete-soft p-[1.125rem]"
      aria-labelledby="streak-title"
    >
      <h2 id="streak-title" className="text-base font-bold">{t.title}</h2>
      {best === 0 ? (
        <p className="col-span-full text-[0.9375rem] text-muted">{t.empty}</p>
      ) : (
        <>
          <p className="col-start-2 row-span-2 row-start-1 text-right font-display text-[2rem] leading-none font-extrabold tracking-[-0.01em]">{t.days(current)}</p>
          <p className="text-[0.9375rem] text-muted">{t.best(best)}</p>
          <p className="text-[0.9375rem] text-muted">{t.perfect(perfect)}</p>
        </>
      )}
    </section>
  );
}

/** Status line of the atlas and practice cards. */
export function PersonalStatus({ locale, page }: { locale: Locale; page: "atlas" | "practice" }) {
  use(browser(BROWSER_ONLY));
  const t = CONTENT[locale];
  const day = useToday();
  const progress = useProgress();
  if (!progress) return null;
  if (page === "atlas") {
    return <span className={CARD_CTA}>{t.atlas.card(atlasTotals(progress.cards, countryIds).facetsMastered)}</span>;
  }
  const due = trainingQueue(progress.cards, day, TRAINABLE_FACETS).length;
  return <span className={due ? CARD_CTA : CARD_CTA_QUIET}>{t.practice.card(due)}</span>;
}

/** Status lines of the profile card: who the player is so far. */
export function ProfileStatus({ locale }: { locale: Locale }) {
  use(browser(BROWSER_ONLY));
  const t = CONTENT[locale];
  const progress = useProgress();
  const profile = useProfile();
  if (!progress) return null;
  const { level, titles } = standingOf(progress);
  const inUse = titles.find((s) => s.earned && s.title.id === profile?.title);
  const who = [profile?.nickname, inUse && titleName(t, inUse.title, profile?.gender ?? "neutral")].filter(Boolean);
  return (
    <>
      {who.length > 0 && <span className="font-semibold break-words">{who.join(" · ")}</span>}
      <span className={CARD_CTA}>
        {t.profile.level(level.level)} · {t.profile.xp(level.into, level.needed)}
      </span>
    </>
  );
}
