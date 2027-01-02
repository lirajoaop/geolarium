"use client";

import { use } from "react";
import { browser } from "react-dom";
import { CONTENT, type PlayableMode } from "@/content";
import { challengeNumber, DAILY_TIME_ZONE } from "@/engine/daily";
import { atlasTotals } from "@/engine/atlas";
import { dayHeight, isDayOver } from "@/engine/path-days";
import { modeStats } from "@/engine/progress";
import { PROMPTS_PER_ROUND } from "@/engine/prompts";
import { playerStreak } from "@/engine/streak";
import { latestTitles } from "@/engine/titles";
import { TRAINABLE_FACETS, trainingQueue } from "@/engine/training";
import type { Locale } from "@/engine/types";
import { countryIds } from "@/lib/game-data";
import { heightText } from "@/lib/metres";
import { usePathDays } from "@/lib/path-store";
import { useProfile } from "@/lib/profile";
import { titleName, useStanding } from "@/lib/standing";
import { useProgress } from "@/lib/store";
import { useToday } from "@/lib/today";
import { Stamp, stampLines, stampLook } from "@/ui/Stamp";
import { CARD_CTA, CARD_CTA_QUIET, CARD_FACT, CARD_FACT_QUIET, GLASS } from "@/ui/styles";

const BROWSER_ONLY = "Depends on today's date and progress saved in this browser.";
/** How many of the last earned stamps the profile card shows. */
const SHOWN = 3;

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

/** Starts today's round of a mode; a shorter label on phones. */
export function PlayButton({ locale }: { locale: Locale }) {
  const t = CONTENT[locale].card;
  return (
    <span className={CARD_CTA_QUIET}>
      <span className="md:hidden">{t.playShort}</span>
      <span className="max-md:hidden">{t.play}</span>
    </span>
  );
}

/** The call to action of a mode card, which reflects today's round. */
export function ModeStatus({ locale, mode }: { locale: Locale; mode: PlayableMode }) {
  use(browser(BROWSER_ONLY));
  const t = CONTENT[locale].card;
  const day = useToday();
  const progress = useProgress();
  if (!progress) return <PlayButton locale={locale} />;
  const round = progress.daily[mode][day];
  const stats = modeStats(progress, mode);
  const cta = !round || round.guesses.length === 0
    ? null
    : round.status === "won"
      ? t.won(round.guesses.length)
      : round.status === "lost"
        ? t.lost
        : t.resume(round.guesses.length);
  const over = round && round.status !== "playing";
  return (
    <>
      {cta === null ? (
        <PlayButton locale={locale} />
      ) : (
        <span className={`${over ? `${CARD_FACT} text-[1.125rem]` : CARD_CTA_QUIET} ${round?.status === "won" ? "before:content-['✓_']" : ""}`}>{cta}</span>
      )}
      <span className={`text-[0.875rem] text-muted ${stats.played ? "" : "max-md:hidden"}`}>{t.stats(stats.won, stats.played)}</span>
    </>
  );
}

/** The call to action of The Climb, which reflects today's round. */
export function PathStatus({ locale }: { locale: Locale }) {
  use(browser(BROWSER_ONLY));
  const t = CONTENT[locale].path;
  const day = useToday();
  const today = usePathDays()?.days[day];
  if (!today) return <span className={CARD_CTA}>{t.start}</span>;
  if (isDayOver(today)) return <span className={`${CARD_FACT} text-[1.125rem] before:content-['✓_']`}>{heightText(dayHeight(today), locale)}</span>;
  return <span className={CARD_CTA}>{t.resume(today.answers.length, PROMPTS_PER_ROUND)}</span>;
}

/** The streak. Before the first day, phones leave it out. */
export function StreakBox({ locale }: { locale: Locale }) {
  use(browser(BROWSER_ONLY));
  const t = CONTENT[locale].streak;
  const day = useToday();
  const progress = useProgress();
  const climbs = usePathDays();
  if (!progress || !climbs) return null;
  const { current, best, perfect } = playerStreak(progress, climbs, day);
  return (
    <section
      className={`${GLASS} grid grid-cols-[1fr_auto] items-center gap-x-4 p-5 ${best === 0 ? "max-md:hidden" : ""}`}
      aria-labelledby="streak-title"
    >
      <h2 id="streak-title" className="text-[1.25rem] font-semibold">{t.title}</h2>
      {best === 0 ? (
        <p className="col-span-full text-[0.9375rem] text-muted">{t.empty}</p>
      ) : (
        <>
          <p className="col-start-2 row-span-2 row-start-1 text-right font-display text-[2.5rem] leading-none font-semibold tracking-[-0.035em]">{t.days(current)}</p>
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
  const standing = useStanding();
  if (!progress || !standing) return null;
  if (page === "atlas") {
    return <span className={CARD_FACT}>{t.atlas.card(atlasTotals(progress.cards, countryIds).facetsMastered, standing.discovered.length)}</span>;
  }
  const due = trainingQueue(progress.cards, day, TRAINABLE_FACETS).length;
  return <span className={due ? CARD_FACT : CARD_FACT_QUIET}>{t.practice.card(due)}</span>;
}

/** Status lines of the profile card: who the player is so far. */
export function ProfileStatus({ locale }: { locale: Locale }) {
  use(browser(BROWSER_ONLY));
  const t = CONTENT[locale];
  const standing = useStanding();
  const profile = useProfile();
  if (!standing) return null;
  const { level, titles } = standing;
  const inUse = titles.find((s) => s.earned && s.title.id === profile?.title);
  const earned = latestTitles(titles, SHOWN);
  const who = [profile?.nickname, inUse && titleName(t, inUse.title, profile?.gender ?? "neutral")].filter(Boolean);
  return (
    <>
      {who.length > 0 && <span className="font-semibold break-words">{who.join(" · ")}</span>}
      <span className={CARD_FACT}>
        {t.profile.level(level.level)} · {t.profile.xp(level.into, level.needed)}
      </span>
      {earned.length > 0 && (
        <span className="mt-2 flex gap-2">
          {earned.map(({ title }) => (
            <Stamp key={title.id} lines={stampLines(titleName(t, title, profile?.gender ?? "neutral"))} look={stampLook(title)} className="w-full min-w-0 max-w-22 flex-1" />
          ))}
        </span>
      )}
    </>
  );
}
