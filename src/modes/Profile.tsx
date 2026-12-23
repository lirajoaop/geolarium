"use client";

import Link from "next/link";
import { use, useEffect } from "react";
import { browser } from "react-dom";
import { CONTENT, regionName, ROUTES, type Content } from "@/content";
import { GENDERS, type Gender } from "@/engine/profile";
import type { Level } from "@/engine/progression";
import { SCOPES, type TitleState } from "@/engine/titles";
import type { Locale } from "@/engine/types";
import { updateProfile, useProfile } from "@/lib/profile";
import { standingOf, titleGoal, titleName } from "@/lib/standing";
import { useProgress } from "@/lib/store";
import { TEXT_LINK } from "@/ui/styles";
import AccountPanel from "./AccountPanel";
import DailyStats from "./DailyStats";
import Nickname from "./Nickname";

const SECTION_TITLE = "mt-6 mb-2 text-[0.9375rem] font-bold text-muted";

/** A bar filled by how far a count has gone. */
function Bar({ have, need, label }: { have: number; need: number; label?: string }) {
  return (
    <span
      className="mt-1.5 block h-2 overflow-hidden rounded-full bg-tile"
      role={label ? "progressbar" : undefined}
      aria-label={label}
      aria-valuemin={label ? 0 : undefined}
      aria-valuemax={label ? need : undefined}
      aria-valuenow={label ? have : undefined}
      aria-hidden={label ? undefined : true}
    >
      <span className="block h-full rounded-full bg-verdete" style={{ width: `${need ? (have / need) * 100 : 0}%` }} />
    </span>
  );
}

function LevelLine({ level, t }: { level: Level; t: Content }) {
  return (
    <div>
      <p className="flex items-baseline justify-between gap-3">
        <span className="font-display text-[1.25rem] font-extrabold">{t.profile.level(level.level)}</span>
        <span className="text-[0.875rem] text-muted tabular-nums">{t.profile.xp(level.into, level.needed)}</span>
      </p>
      <Bar have={level.into} need={level.needed} label={t.profile.xpLabel(level.level, level.into, level.needed)} />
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
    <section className="mb-4 rounded-[1.25rem] border-[1.5px] border-line bg-panel p-4" aria-label={t.profile.name}>
      <p className={`mb-2 font-bold ${shown ? "text-verdete" : "text-muted"}`}>
        {shown ? titleName(t, shown.title, profile?.gender ?? "neutral") : t.profile.noTitle}
      </p>
      <LevelLine level={level} t={t} />
      <Link href={ROUTES[locale].profile} className={`${TEXT_LINK} mt-3 inline-block`}>
        {t.profile.toProfile(earned, titles.length)}
      </Link>
    </section>
  );
}

function TitleItem({ state, gender, shown, t }: { state: TitleState; gender: Gender; shown: boolean; t: Content }) {
  const { title, earned, have, need } = state;
  const name = titleName(t, title, gender);
  return (
    <li className={`rounded-xl border-[1.5px] bg-panel px-3 py-2.5 ${shown ? "border-verdete" : "border-line"}`}>
      <p className="flex items-baseline justify-between gap-3">
        <span className={`font-semibold ${earned ? "" : "text-muted"}`}>{name}</span>
        <span className="flex-none text-[0.8125rem] text-muted tabular-nums">
          {earned ? t.profile.earned : t.profile.progress(have, need)}
        </span>
      </p>
      <p className="text-[0.8125rem] text-muted">{titleGoal(t, title)}</p>
      {earned ? (
        <button
          type="button"
          aria-pressed={shown}
          onClick={() => updateProfile((p) => ({ ...p, title: shown ? null : title.id }))}
          className="mt-2 min-h-11 cursor-pointer rounded-lg border-[1.5px] border-line-strong px-3 text-[0.875rem] font-bold text-ink hover:border-ink aria-pressed:border-verdete aria-pressed:bg-verdete aria-pressed:text-on-verdete"
        >
          {shown ? t.profile.shown : t.profile.show}
        </button>
      ) : (
        <Bar have={have} need={need} />
      )}
    </li>
  );
}

/** Level, XP and every title, earned or still to reach. */
export default function Profile({ locale }: { locale: Locale }) {
  use(browser("The profile is drawn from progress saved in this browser."));
  const t = CONTENT[locale];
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

  if (!standing) return null;
  const gender = profile?.gender ?? "neutral";
  const inUse = standing.titles.find((s) => s.earned && s.title.id === profile?.title);
  const ladder = (scope: (typeof SCOPES)[number]) => standing.titles.filter((s) => s.title.kind === "ladder" && s.title.scope === scope);
  const milestones = standing.titles.filter((s) => s.title.kind === "milestone");
  const item = (state: TitleState) => (
    <TitleItem key={state.title.id} state={state} gender={gender} shown={profile?.title === state.title.id} t={t} />
  );

  return (
    <div>
      <section className="rounded-[1.25rem] border-[1.5px] border-line bg-panel p-4">
        <Nickname t={t} />
        <p className={`mb-3 font-bold ${inUse ? "text-verdete" : "text-muted"}`}>
          {inUse ? titleName(t, inUse.title, gender) : t.profile.noTitle}
        </p>
        <LevelLine level={standing.level} t={t} />
        <p className="mt-2 text-[0.875rem] text-muted tabular-nums">{t.profile.totalXp(standing.xp)}</p>
      </section>
      <p className="mt-3 max-w-[44rem] text-[0.875rem] text-muted">{t.profile.xpRules}</p>

      {/* English titles have no gender, so only Portuguese offers the choice. */}
      {locale === "pt" && (
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
          <span id="gender-label" className="font-semibold">
            {t.profile.genderLabel}
          </span>
          <div role="group" aria-labelledby="gender-label" className="flex rounded-xl border-[1.5px] border-line-strong p-1">
            {GENDERS.map((g) => (
              <button
                key={g}
                type="button"
                aria-pressed={g === gender}
                onClick={() => updateProfile((p) => ({ ...p, gender: g }))}
                className="min-h-11 cursor-pointer rounded-lg px-3 font-bold min-[24rem]:px-4 text-ink hover:bg-verdete-soft aria-pressed:bg-verdete aria-pressed:text-on-verdete"
              >
                {t.profile.genders[g]}
              </button>
            ))}
          </div>
        </div>
      )}

      <AccountPanel locale={locale} titleClass={SECTION_TITLE} />

      <DailyStats locale={locale} titleClass={SECTION_TITLE} />

      <h2 className={SECTION_TITLE}>{t.profile.ladderTitle}</h2>
      <p className="mb-3 max-w-[44rem] text-[0.875rem] text-muted">{t.profile.ladderHint}</p>
      {SCOPES.map((scope) => (
        <section key={scope} className="mb-4">
          <h3 className="mb-1.5 font-bold">{scope === "world" ? t.profile.world : regionName(locale, scope)}</h3>
          <ul className="grid gap-1.5 sm:grid-cols-3">{ladder(scope).map(item)}</ul>
        </section>
      ))}

      <h2 className={SECTION_TITLE}>{t.profile.milestonesTitle}</h2>
      <ul className="grid gap-1.5 sm:grid-cols-2">{milestones.map(item)}</ul>
    </div>
  );
}
