"use client";

import { useId, useState } from "react";
import { CONTENT, type Content } from "@/content";
import type { Gender } from "@/engine/profile";
import { latestTitles, nearestTitles, type TitleState } from "@/engine/titles";
import type { Locale } from "@/engine/types";
import { updateProfile } from "@/lib/profile";
import { titleGoal, titleName } from "@/lib/standing";
import { Meter } from "@/ui/Meter";
import { Stamp, stampLines, stampLook } from "@/ui/Stamp";
import { GLASS } from "@/ui/styles";

/** How many stamps still to earn are drawn; the others wait in a list. */
const NEXT = 4;
/** Earned stamps a phone shows before the button that opens the rest (`nth-child` in the list below). */
const PHONE_EARNED = 6;
const GRID = "grid gap-x-3 gap-y-5 max-md:grid-cols-[repeat(auto-fill,minmax(4.75rem,1fr))] md:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]";
/** Those still to earn go in rows on a phone, with the drawing beside the goal. */
const NEXT_LIST = "grid gap-x-3 gap-y-3 md:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] md:gap-y-5";
const GROUP_TITLE = "mt-6 mb-3 font-semibold";

type Item = { state: TitleState; gender: Gender; t: Content };

/** A stamp still to earn, and what it takes. */
function NextStamp({ state, gender, t }: Item) {
  const { title, have, need } = state;
  const name = titleName(t, title, gender);
  const progress = t.profile.progress(have, need);
  return (
    <li className="flex items-center gap-3.5 md:flex-col md:gap-0 md:text-center">
      <Stamp lines={stampLines(name)} look={stampLook(title)} pending note={progress} className="w-18 flex-none md:w-full md:max-w-36" />
      <div className="min-w-0 md:mt-1.5">
        <p className="font-semibold md:sr-only">
          {name} <span className="font-normal whitespace-nowrap text-muted tabular-nums">· {progress}</span>
        </p>
        <p className="text-[0.875rem] leading-snug text-muted">{titleGoal(t, title)}</p>
      </div>
    </li>
  );
}

function EarnedStamp({ state, gender, t, shown }: Item & { shown: boolean }) {
  const { title } = state;
  const name = titleName(t, title, gender);
  return (
    <li className="flex flex-col items-center text-center">
      <Stamp
        lines={stampLines(name)}
        look={stampLook(title)}
        className="w-full max-w-36 animate-stamp motion-reduce:animate-none"
      />
      {/* Three to a row, the name inside the drawing is small on a phone. */}
      <p className="mt-1.5 text-[0.875rem] leading-tight font-semibold md:sr-only">
        {name}
        <span className="sr-only">: {t.profile.earned}</span>
      </p>
      <p className="mt-0.5 text-[0.8125rem] leading-snug text-muted md:mt-1.5 md:text-[0.875rem]">{titleGoal(t, title)}</p>
      <button
        type="button"
        aria-pressed={shown}
        aria-label={`${shown ? t.profile.shown : t.profile.show}: ${name}`}
        onClick={() => updateProfile((p) => ({ ...p, title: shown ? null : title.id }))}
        className="mt-auto min-h-11 cursor-pointer rounded-full px-1.5 text-[0.875rem] font-semibold text-ink underline underline-offset-4 hover:bg-ink/10 aria-pressed:bg-act aria-pressed:text-on-act aria-pressed:no-underline md:px-3 md:text-[0.9375rem]"
      >
        {shown ? t.profile.shown : t.profile.show}
      </button>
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
      <Meter have={state.have} need={state.need} className="h-2" />
    </li>
  );
}

/** Every title as a passport stamp: the earned ones, the closest to come, and the rest in a list. */
export default function Stamps({ locale, titles, gender, inUse }: { locale: Locale; titles: TitleState[]; gender: Gender; inUse: string | null }) {
  const t = CONTENT[locale];
  // Latest first, so the phone folds the old ones.
  const earned = latestTitles(titles, titles.length).reverse();
  const folds = earned.length > PHONE_EARNED;
  const listId = useId();
  const [open, setOpen] = useState(false);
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
        <ul id={listId} className={`mt-4 ${GRID} ${folds && !open ? "max-md:[&>li:nth-child(n+7)]:hidden" : ""}`}>
          {earned.map((s) => (
            <EarnedStamp key={s.title.id} state={s} gender={gender} shown={inUse === s.title.id} t={t} />
          ))}
        </ul>
      )}
      {folds && (
        <button
          type="button"
          className="mt-2 min-h-11 cursor-pointer font-semibold underline underline-offset-4 md:hidden"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? t.profile.fewerEarned : t.profile.allEarned(earned.length)}
        </button>
      )}
      {next.length > 0 && (
        <>
          <h3 className={GROUP_TITLE}>{earned.length ? t.profile.nextStamps : t.profile.firstStamps}</h3>
          <ul className={NEXT_LIST}>
            {next.map((s) => (
              <NextStamp key={s.title.id} state={s} gender={gender} t={t} />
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
