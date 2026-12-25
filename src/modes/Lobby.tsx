import Link from "next/link";
import { Suspense } from "react";
import { CONTENT, ROUTES, type PlayableMode } from "@/content";
import type { Locale } from "@/engine/types";
import { HEAT_GRADIENT } from "@/globe/palette";
import { Balloon } from "@/ui/Balloon";
import { CARD_CTA, GLASS, HEADLINE } from "@/ui/styles";
import { ModeStatus, PersonalStatus, ProfileStatus, StreakBox, TodayLine } from "./LobbyStatus";
import { PlayerOrb } from "./PlayerOrb";

const MODES: PlayableMode[] = ["hotcold", "flag"];
const PERSONAL = ["atlas", "practice", "profile"] as const;
const CARD = `${GLASS} group relative h-full overflow-hidden text-ink no-underline transition-transform duration-200 hover:-translate-y-1 motion-reduce:transition-none motion-reduce:hover:translate-y-0`;
const CARD_TEXT = "relative flex min-w-0 flex-1 flex-col";
const CARD_BLURB = "mt-1 text-muted";
/** On the right of the card; on a wide screen, beside the button too. */
const MODE_ART = "col-start-2 row-start-1 w-16 self-start min-[24rem]:w-20 xl:row-end-3";

/** What each mode is about at a glance: a balloon over the heat scale, and a flag in the wind. */
function ModeArt({ mode }: { mode: PlayableMode }) {
  if (mode === "hotcold") {
    return (
      <>
        <span className="absolute inset-x-0 bottom-0 h-2" style={{ background: HEAT_GRADIENT }} aria-hidden="true" />
        <Balloon className={`${MODE_ART} md:w-28`} />
      </>
    );
  }
  return (
    <svg viewBox="0 0 60 60" className={`${MODE_ART} md:w-24`} aria-hidden="true">
      <path d="M8 6v52" stroke="var(--ink)" strokeWidth="4" strokeLinecap="round" />
      <path d="M10 8c14-6 24 7 42 0v28c-18 7-28-6-42 0z" fill="#ff7a3d" />
      <path d="M10 17c14-6 24 7 42 0v10c-18 7-28-6-42 0z" fill="#fffaf0" />
    </svg>
  );
}

/** Drawings of the atlas (a globe with known lands), practice (Leitner boxes) and the profile (a passport). */
function PersonalArt({ page }: { page: "atlas" | "practice" | "profile" }) {
  if (page === "profile") {
    return (
      <svg viewBox="0 0 48 48" className="size-12 flex-none" aria-hidden="true">
        <rect x="9" y="4" width="30" height="40" rx="4" fill="var(--verdete)" stroke="var(--ink)" strokeWidth="2" />
        <circle cx="24" cy="19" r="8" fill="none" stroke="var(--on-verdete)" strokeWidth="2" />
        <path d="M16 19h16M24 11c-4 4.5-4 11.5 0 16M24 11c4 4.5 4 11.5 0 16M17 35h14" fill="none" stroke="var(--on-verdete)" strokeWidth="1.75" strokeLinecap="round" />
      </svg>
    );
  }
  if (page === "atlas") {
    return (
      <svg viewBox="0 0 48 48" className="size-12 flex-none" aria-hidden="true">
        <circle cx="24" cy="24" r="20" fill="var(--ocean)" />
        <path d="M14 15c5-3 10-1 11 3s-3 6-7 7-6-6-4-10Z" fill="var(--atlas-4)" />
        <path d="M27 29c4-1 8 1 8 4s-4 5-7 4-4-7-1-8Z" fill="var(--atlas-1)" />
        <path d="M30 12c3 0 6 2 5 4s-5 1-6-1 0-3 1-3Z" fill="var(--atlas-learning)" />
        <circle cx="24" cy="24" r="20" fill="none" stroke="var(--ink)" strokeWidth="2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 48 48" className="size-12 flex-none" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <rect
          key={i}
          x={4 + i * 8.4}
          y={36 - i * 6}
          width="6.4"
          height={8 + i * 6}
          rx="1.5"
          fill={i >= 3 ? "var(--verdete)" : "var(--paper-deep)"}
          stroke="var(--ink)"
          strokeWidth="1.5"
        />
      ))}
    </svg>
  );
}

export function Lobby({ locale }: { locale: Locale }) {
  const t = CONTENT[locale];
  return (
    <div>
      <section className="grid items-center gap-x-8 pt-2 pb-6 md:grid-cols-2 md:py-8">
        <div className="relative mx-auto w-[min(68vw,18rem)] md:order-last md:w-[min(100%,26rem)]">
          <PlayerOrb className="w-full" />
          <Balloon className="absolute top-[4%] -right-[12%] w-[27%] md:max-xl:right-0" />
        </div>
        <div className="mt-7 md:mt-0">
          <h1 className={`${HEADLINE} max-w-[12ch] text-[length:clamp(2.5rem,11vw,5rem)] leading-[0.98]`}>{t.hero}</h1>
          <p className="mt-3 max-w-[26rem] text-[1.125rem]">{t.tagline}</p>
          <p className="mt-1 min-h-[1.6em] text-muted first-letter:uppercase">
            <Suspense fallback={<span>&nbsp;</span>}>
              <TodayLine locale={locale} />
            </Suspense>
          </p>
        </div>
      </section>

      <ul className="grid gap-3 md:grid-cols-[1.35fr_1fr] md:gap-4">
        {MODES.map((mode) => (
          <li key={mode}>
            <Link href={ROUTES[locale][mode]} className={`${CARD} grid grid-cols-[1fr_auto] grid-rows-[1fr_auto] gap-x-3 p-5 pb-6 md:p-7`}>
              <span className={CARD_TEXT}>
                <span className="font-display text-[1.75rem] leading-[1.05] font-semibold tracking-[-0.03em] md:text-[2.25rem]">{t.modes[mode].name}</span>
                <span className={CARD_BLURB}>{t.modes[mode].blurb}</span>
              </span>
              {/* The button takes a row of its own while the card is narrow, so its label fits on one line. */}
              <span className="col-start-1 -col-end-1 row-start-2 flex flex-col xl:col-end-2">
                <Suspense fallback={<span className={CARD_CTA}>{t.card.play}</span>}>
                  <ModeStatus locale={locale} mode={mode} />
                </Suspense>
              </span>
              <ModeArt mode={mode} />
            </Link>
          </li>
        ))}
      </ul>

      <ul className="mt-3 grid gap-3 sm:grid-cols-2 md:mt-4 md:grid-cols-[1fr_1fr_1.3fr] md:gap-4">
        {PERSONAL.map((page) => (
          <li key={page} className={`min-w-0 ${page === "profile" ? "sm:col-span-2 md:col-span-1" : ""}`}>
            <Link href={ROUTES[locale][page]} className={`${CARD} flex gap-3.5 p-5`}>
              <PersonalArt page={page} />
              <span className={CARD_TEXT}>
                <span className="font-display text-[1.375rem] leading-[1.1] font-semibold tracking-[-0.02em]">{t[page].name}</span>
                <span className={CARD_BLURB}>{t[page].blurb}</span>
                <Suspense fallback={null}>
                  {page === "profile" ? <ProfileStatus locale={locale} /> : <PersonalStatus locale={locale} page={page} />}
                </Suspense>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <div className="mt-3 md:mt-4">
        <Suspense fallback={null}>
          <StreakBox locale={locale} />
        </Suspense>
      </div>
      <p className="mt-4 text-[0.875rem] text-muted">{t.dayTurns}</p>
    </div>
  );
}
