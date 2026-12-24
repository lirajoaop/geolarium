"use client";

import { CONTENT, type Content } from "@/content";
import type { Gender } from "@/engine/profile";
import { nearestTitles, TITLES, type TitleState } from "@/engine/titles";
import type { Locale } from "@/engine/types";
import { updateProfile } from "@/lib/profile";
import { titleGoal, titleName } from "@/lib/standing";
import { Meter } from "@/ui/Meter";
import { Stamp, stampLines } from "@/ui/Stamp";
import { GLASS } from "@/ui/styles";

/** How many stamps still to earn are drawn; the others wait in a list. */
const NEXT = 4;
const GRID = "grid grid-cols-[repeat(auto-fill,minmax(7.25rem,1fr))] gap-x-3 gap-y-5 md:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]";
const GROUP_TITLE = "mt-6 mb-3 font-semibold";

/** Each title always gets the same frame, ink and tilt. */
const lookOf = (state: TitleState) => TITLES.findIndex((title) => title.id === state.title.id);

type Item = { state: TitleState; gender: Gender; t: Content };

function StampItem({ state, gender, t, shown = false }: Item & { shown?: boolean }) {
  const { title, earned, have, need } = state;
  const name = titleName(t, title, gender);
  return (
    <li className="flex flex-col items-center text-center">
      <p className="sr-only">
        {name}: {earned ? t.profile.earned : t.profile.progress(have, need)}
      </p>
      <Stamp
        lines={stampLines(name)}
        look={lookOf(state)}
        pending={!earned}
        note={earned ? undefined : t.profile.progress(have, need)}
        className={`w-full max-w-36 ${earned ? "animate-stamp motion-reduce:animate-none" : ""}`}
      />
      <p className="mt-1.5 text-[0.875rem] leading-snug text-muted">{titleGoal(t, title)}</p>
      {earned && (
        <button
          type="button"
          aria-pressed={shown}
          aria-label={`${shown ? t.profile.shown : t.profile.show}: ${name}`}
          onClick={() => updateProfile((p) => ({ ...p, title: shown ? null : title.id }))}
          className="mt-auto min-h-11 cursor-pointer rounded-full px-3 text-[0.9375rem] font-semibold text-ink underline underline-offset-4 hover:bg-ink/10 aria-pressed:bg-act aria-pressed:text-on-act aria-pressed:no-underline"
        >
          {shown ? t.profile.shown : t.profile.show}
        </button>
      )}
    </li>
  );
}

function PendingRow({ state, gender, t }: Item) {
  return (
    <li>
      <p className="flex items-baseline justify-between gap-3">
        <span className="font-semibold">{titleName(t, state.title, gender)}</span>
        <span className="flex-none text-[0.875rem] text-muted tabular-nums">{t.profile.progress(state.have, state.need)}</span>
      </p>
      <p className="mb-1.5 text-[0.875rem] text-muted">{titleGoal(t, state.title)}</p>
      <Meter have={state.have} need={state.need} className="h-1.5" />
    </li>
  );
}

/** Every title as a passport stamp: the earned ones, the closest to come, and the rest in a list. */
export default function Stamps({ locale, titles, gender, inUse }: { locale: Locale; titles: TitleState[]; gender: Gender; inUse: string | null }) {
  const t = CONTENT[locale];
  const earned = titles.filter((s) => s.earned);
  const next = nearestTitles(titles, NEXT);
  const rest = titles.filter((s) => !s.earned && !next.includes(s));
  return (
    <section aria-labelledby="stamps-title" className={`${GLASS} overflow-x-clip p-5 md:p-7`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id="stamps-title" className="text-[1.5rem] font-semibold">
          {t.profile.stampsTitle}
        </h2>
        <p className="text-[0.9375rem] text-muted tabular-nums">{t.profile.stampsCount(earned.length, titles.length)}</p>
      </div>
      {earned.length > 0 && (
        <ul className={`mt-4 ${GRID}`}>
          {earned.map((s) => (
            <StampItem key={s.title.id} state={s} gender={gender} shown={inUse === s.title.id} t={t} />
          ))}
        </ul>
      )}
      {next.length > 0 && (
        <>
          <h3 className={GROUP_TITLE}>{earned.length ? t.profile.nextStamps : t.profile.firstStamps}</h3>
          <ul className={GRID}>
            {next.map((s) => (
              <StampItem key={s.title.id} state={s} gender={gender} t={t} />
            ))}
          </ul>
        </>
      )}
      {rest.length > 0 && (
        <details className="mt-5">
          <summary className="flex min-h-11 w-fit cursor-pointer items-center font-semibold underline underline-offset-4">
            {t.profile.allStamps(rest.length)}
          </summary>
          <ul className="mt-2 grid gap-x-8 gap-y-4 sm:grid-cols-2">
            {rest.map((s) => (
              <PendingRow key={s.title.id} state={s} gender={gender} t={t} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
