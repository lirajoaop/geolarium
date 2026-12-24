"use client";

import Link from "next/link";
import { use, useEffect, useMemo } from "react";
import { browser } from "react-dom";
import { CONTENT, ROUTES, type Content } from "@/content";
import { atlasTotals, countryBoxes } from "@/engine/atlas";
import { MASTERED_BOX } from "@/engine/leitner";
import { currentStreak, modeStats } from "@/engine/progress";
import { GENDERS } from "@/engine/profile";
import type { Level } from "@/engine/progression";
import type { Locale } from "@/engine/types";
import { Orb } from "@/globe/Orb";
import { countries, countryIds } from "@/lib/game-data";
import { updateProfile, useProfile } from "@/lib/profile";
import { standingOf, titleName } from "@/lib/standing";
import { useProgress } from "@/lib/store";
import { useToday } from "@/lib/today";
import { Meter } from "@/ui/Meter";
import { BUTTON_PRIMARY, GLASS, HEADLINE, TEXT_LINK } from "@/ui/styles";
import AccountPanel from "./AccountPanel";
import DailyStats from "./DailyStats";
import Nickname from "./Nickname";
import Stamps from "./Stamps";

const DAILY_MODES = ["hotcold", "flag"] as const;

function LevelLine({ level, t }: { level: Level; t: Content }) {
  return (
    <div>
      <p className="mb-1.5 flex items-baseline justify-between gap-3">
        <span className="font-display text-[1.25rem] font-semibold">{t.profile.level(level.level)}</span>
        <span className="text-[0.9375rem] text-muted tabular-nums">{t.profile.xp(level.into, level.needed)}</span>
      </p>
      <Meter have={level.into} need={level.needed} label={t.profile.xpLabel(level.level, level.into, level.needed)} />
    </div>
  );
}

/** Top of the atlas: the title the player shows and their level, with a way to the profile. */
export function StandingSummary({ locale }: { locale: Locale }) {
  const t = CONTENT[locale];
  const progress = useProgress();
  const profile = useProfile();
  if (!progress) return null;
  const { level, titles } = standingOf(progress);
  const shown = titles.find((s) => s.earned && s.title.id === profile?.title);
  const earned = titles.filter((s) => s.earned).length;
  return (
    <section className={`${GLASS} mb-4 p-4`} aria-label={t.profile.name}>
      <p className={`mb-2 font-semibold ${shown ? "text-verdete" : "text-muted"}`}>
        {shown ? titleName(t, shown.title, profile?.gender ?? "neutral") : t.profile.noTitle}
      </p>
      <LevelLine level={level} t={t} />
      <Link href={ROUTES[locale].profile} className={`${TEXT_LINK} mt-3 inline-block`}>
        {t.profile.toProfile(earned, titles.length)}
      </Link>
    </section>
  );
}

function Figure({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex flex-col-reverse justify-end">
      <dt className="text-[0.875rem] leading-tight text-muted">{label}</dt>
      <dd className="font-display text-[2rem] leading-none font-semibold tabular-nums md:text-[2.75rem]">{value}</dd>
    </div>
  );
}

/** The player's globe, nickname, title and level, then their stamps, their account and their daily stats. */
export default function Profile({ locale }: { locale: Locale }) {
  use(browser("The profile is drawn from progress saved in this browser."));
  const t = CONTENT[locale];
  const today = useToday();
  const progress = useProgress();
  const profile = useProfile();
  const standing = progress ? standingOf(progress) : null;

  // Everything on this page has been seen: the unlock notice has nothing left to say.
  useEffect(() => {
    if (!standing) return;
    const titles = standing.titles.filter((s) => s.earned).map((s) => s.title.id);
    updateProfile((p) =>
      p.seen && p.seen.level === standing.level.level && p.seen.titles.length === titles.length
        ? p
        : { ...p, seen: { titles, level: standing.level.level } },
    );
  }, [standing]);

  const cards = progress?.cards;
  const lands = useMemo(() => {
    const known = new Set<string>();
    const learning = new Set<string>();
    for (const { id, numeric } of cards ? countries : []) {
      const boxes = Object.values(countryBoxes(cards!, id));
      if (boxes.every((box) => box === MASTERED_BOX)) known.add(numeric);
      else if (boxes.some((box) => box > 0)) learning.add(numeric);
    }
    return { known, learning };
  }, [cards]);

  if (!progress || !standing) return null;
  const gender = profile?.gender ?? "neutral";
  const inUse = standing.titles.find((s) => s.earned && s.title.id === profile?.title);
  const empty = progress.events.length === 0;

  return (
    <div className="grid gap-4 md:gap-5">
      <section className="grid items-center gap-x-10 md:min-h-96 md:grid-cols-[1fr_minmax(0,25rem)]">
        <Orb known={lands.known} learning={lands.learning} className="mx-auto mt-2 w-[min(72vw,19rem)] md:order-last md:w-full" />
        <div className="relative mt-5 min-w-0">
          {empty && (
            <>
              <h2 className={`${HEADLINE} text-[2.25rem] leading-[1.04] md:text-[3.5rem]`}>{t.profile.emptyTitle}</h2>
              <p className="mt-2 text-[1.0625rem]">{t.profile.emptyText}</p>
              <Link href={ROUTES[locale].hotcold} className={`${BUTTON_PRIMARY} mt-4 mb-3`}>
                {t.card.play}
              </Link>
            </>
          )}
          <Nickname t={t} />
          {!empty && (
            <>
              <p className={`mb-4 text-[1.0625rem] font-semibold ${inUse ? "text-verdete" : "text-muted"}`}>
                {inUse ? titleName(t, inUse.title, gender) : t.profile.noTitle}
              </p>
              <LevelLine level={standing.level} t={t} />
              <details className="mt-1">
                <summary className="flex min-h-11 w-fit cursor-pointer items-center text-[0.9375rem] underline underline-offset-4">{t.profile.xpTitle}</summary>
                <p className="max-w-[36rem] text-[0.9375rem]">
                  {t.profile.xpRules} {t.profile.totalXp(standing.xp)}.
                </p>
              </details>
            </>
          )}
        </div>
      </section>

      {!empty && (
        <dl className={`${GLASS} grid grid-cols-3 gap-3 p-5 md:px-7`}>
          <Figure value={currentStreak(progress, DAILY_MODES, today)} label={t.profile.figures.streak} />
          <Figure value={DAILY_MODES.reduce((sum, mode) => sum + modeStats(progress, mode).won, 0)} label={t.profile.figures.wins} />
          <Figure value={atlasTotals(progress.cards, countryIds).countriesMastered} label={t.profile.figures.mastered} />
        </dl>
      )}

      <Stamps locale={locale} titles={standing.titles} gender={gender} inUse={inUse?.title.id ?? null} />

      {/* English titles have no gender, so only Portuguese offers the choice. */}
      {locale === "pt" && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-1">
          <span id="gender-label" className="font-semibold">
            {t.profile.genderLabel}
          </span>
          <div role="group" aria-labelledby="gender-label" className={`${GLASS} flex rounded-full! p-1`}>
            {GENDERS.map((g) => (
              <button
                key={g}
                type="button"
                aria-pressed={g === gender}
                onClick={() => updateProfile((p) => ({ ...p, gender: g }))}
                className="min-h-11 cursor-pointer rounded-full px-3 font-semibold text-ink hover:bg-ink/10 min-[24rem]:px-4 aria-pressed:bg-act aria-pressed:text-on-act"
              >
                {t.profile.genders[g]}
              </button>
            ))}
          </div>
        </div>
      )}

      <AccountPanel locale={locale} />

      {!empty && (
        <section>
          <DailyStats locale={locale} titleClass="mt-3 text-[1.5rem] font-semibold" />
        </section>
      )}
    </div>
  );
}
