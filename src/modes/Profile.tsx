"use client";

import Link from "next/link";
import { use, useEffect } from "react";
import { browser } from "react-dom";
import { CONTENT, ROUTES, type Content } from "@/content";
import { atlasTotals } from "@/engine/atlas";
import { climbedDays } from "@/engine/path-days";
import { modeStats } from "@/engine/progress";
import { GENDERS } from "@/engine/profile";
import type { Level } from "@/engine/progression";
import { GUESS_MODES, playerStreak } from "@/engine/streak";
import type { Locale } from "@/engine/types";
import { countryIds } from "@/lib/game-data";
import { GROUPS_ENABLED } from "@/lib/groups-api";
import { usePathDays } from "@/lib/path-store";
import { updateProfile, useProfile } from "@/lib/profile";
import { titleName, useStanding } from "@/lib/standing";
import { useProgress } from "@/lib/store";
import { useToday } from "@/lib/today";
import { Meter } from "@/ui/Meter";
import { BUTTON_PRIMARY, GLASS, HEADLINE, TEXT_LINK } from "@/ui/styles";
import AccountPanel from "./AccountPanel";
import DailyStats from "./DailyStats";
import { GroupsCard } from "./GroupsCard";
import Nickname from "./Nickname";
import { PlayerOrb } from "./PlayerOrb";
import Stamps from "./Stamps";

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
  const standing = useStanding();
  const profile = useProfile();
  if (!standing) return null;
  const { level, titles } = standing;
  const shown = titles.find((s) => s.earned && s.title.id === profile?.title);
  const earned = titles.filter((s) => s.earned).length;
  return (
    <section className={`${GLASS} p-4 md:p-5`} aria-label={t.profile.name}>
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
  const climbs = usePathDays();
  const profile = useProfile();
  const standing = useStanding();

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

  if (!progress || !standing || !climbs) return null;
  const gender = profile?.gender ?? "neutral";
  const inUse = standing.titles.find((s) => s.earned && s.title.id === profile?.title);
  /** Nothing in the atlas yet: no country played, nor discovered in a climb. Climbs have figures of their own. */
  const empty = progress.events.length === 0 && standing.discovered.length === 0;
  const hasFigures = !empty || climbedDays(climbs).size > 0;
  /** Something of the player's to show under the name: even with a blank atlas, the XP of a climb with no right answer. */
  const hasStanding = !empty || standing.xp > 0;

  return (
    <div className="grid gap-4 md:gap-5">
      <section className="grid items-center gap-x-10 md:min-h-96 md:grid-cols-[1fr_minmax(0,25rem)]">
        <PlayerOrb className="mx-auto mt-2 w-[min(46vw,12rem)] md:order-last md:w-full" />
        <div className="relative mt-4 min-w-0">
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
          {hasStanding && (
            <>
              <p className={`mt-2 mb-4 text-[1.0625rem] font-semibold ${inUse ? "text-verdete" : "text-muted"}`}>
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

      {hasFigures && (
        <dl className={`${GLASS} grid grid-cols-3 gap-3 p-5 md:px-7`}>
          <Figure value={playerStreak(progress, climbs, today).current} label={t.profile.figures.streak} />
          <Figure value={GUESS_MODES.reduce((sum, mode) => sum + modeStats(progress, mode).won, 0)} label={t.profile.figures.wins} />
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

      {GROUPS_ENABLED && <GroupsCard locale={locale} />}

      <AccountPanel locale={locale} />

      {hasFigures && (
        <section>
          <DailyStats locale={locale} titleClass="mt-3 text-[1.5rem] font-semibold" />
        </section>
      )}
    </div>
  );
}
