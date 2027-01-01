import Link from "next/link";
import { Suspense } from "react";
import { CONTENT, ROUTES, type PlayableMode } from "@/content";
import type { Locale } from "@/engine/types";
import { GROUPS_ENABLED } from "@/lib/groups-api";
import { HEAT_GRADIENT } from "@/globe/palette";
import { Balloon } from "@/ui/Balloon";
import { UnlockNotice } from "@/ui/UnlockNotice";
import { CARD, CARD_BLURB, CARD_CTA, CARD_TEXT, CARD_TITLE, HEADLINE } from "@/ui/styles";
import { GroupsCard } from "./GroupsCard";
import { ModeStatus, PathStatus, PersonalStatus, PlayButton, ProfileStatus, StreakBox, TodayLine } from "./LobbyStatus";
import { PlayerOrb } from "./PlayerOrb";

/** The other two challenges of the day, under The Climb. */
const MODES: PlayableMode[] = ["hotcold", "flag"];
const TODAY = "mt-1 min-h-[1.6em] text-muted first-letter:uppercase";
const PERSONAL = ["atlas", "practice", "profile"] as const;
const MODE_NAME = "font-display text-[1.75rem] leading-[1.05] font-semibold tracking-[-0.03em]";
/** On the right of the card; on a wide screen, beside the button too. */
const MODE_ART = "col-start-2 row-start-1 self-start xl:row-end-3";
/**
 * The balloon is taller than it is wide. So that it leaves no gap under the description, it stands beside the button too
 * where the card has room, and elsewhere is about as tall as the flag: on a phone, and on a narrow card of a phone on its side.
 */
const BALLOON_ART = `${MODE_ART} h-20 w-auto md:row-end-3 md:h-auto md:w-28 md:max-lg:shallow:row-end-auto md:max-lg:shallow:h-24 md:max-lg:shallow:w-auto`;
const FLAG_ART = `${MODE_ART} w-16 min-[24rem]:w-20 md:w-24`;

/** What each mode is about at a glance: a balloon over the heat scale, and a flag in the wind. */
function ModeArt({ mode }: { mode: PlayableMode }) {
  if (mode === "hotcold") {
    return (
      <>
        <span className="absolute inset-x-0 bottom-0 h-2" style={{ background: HEAT_GRADIENT }} aria-hidden="true" />
        <Balloon className={BALLOON_ART} />
      </>
    );
  }
  return (
    <svg viewBox="0 0 60 60" className={FLAG_ART} aria-hidden="true">
      <path d="M8 6v52" stroke="var(--ink)" strokeWidth="4" strokeLinecap="round" />
      <path d="M10 8c14-6 24 7 42 0v28c-18 7-28-6-42 0z" fill="#ff7a3d" />
      <path d="M10 17c14-6 24 7 42 0v10c-18 7-28-6-42 0z" fill="#fffaf0" />
    </svg>
  );
}

/**
 * The balloon beside the summit, for The Climb: only the peak in the corner of
 * the card on a phone, the whole range over its right half on a screen with room.
 */
function PathArt() {
  return (
    <svg
      viewBox="0 0 200 60"
      preserveAspectRatio="xMidYMid slice"
      className="absolute top-4 right-4 size-16 min-[24rem]:size-20 md:inset-y-0 md:right-0 md:h-full md:w-1/2 md:shallow:top-5 md:shallow:right-5 md:shallow:bottom-auto md:shallow:size-28"
      aria-hidden="true"
    >
      <g className="max-md:hidden shallow:hidden" fill="var(--verdete)" opacity="0.4">
        <path d="M46 60 61 42l5 5 12-17 20 30z" className="max-lg:hidden" />
        <path d="M112 60l24-30 7 7 9-11 30 34z" />
      </g>
      <path d="M71 60 97 15l8 11 5-5 19 39z" fill="var(--verdete)" />
      <path d="M97 15 88 31l6-3 4 5 5-5 5 1-3-5z" fill="#fffaf0" />
      <path d="M97 15V5l9 3.5-9 3.5" fill="#ff7a3d" stroke="var(--ink)" strokeWidth="1.5" strokeLinejoin="round" />
      <Balloon x={113} y={3} width={15} height={22} />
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
      <div className="shallow:grid shallow:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] shallow:gap-3 md:shallow:gap-4">
        <section className="grid grid-cols-[1fr_auto] items-center gap-x-4 pb-4 md:grid-cols-2 md:gap-x-8 md:py-[clamp(1rem,10svh-3.5rem,2rem)] shallow:grid-cols-[1fr_auto] shallow:gap-x-3 shallow:self-center shallow:py-0">
          {/* On a phone the globe stands beside the title, and elsewhere it gives way to the height, so the first challenge is on the first screen. */}
          <div className="relative order-last mr-3 w-[min(32vw,11rem)] md:mx-auto md:w-[min(100%,26rem,100svh-23rem)] shallow:mr-3 shallow:w-[clamp(5rem,26vw-4.5rem,11rem)]">
            <PlayerOrb className="w-full" />
            <Balloon className="absolute top-[4%] -right-[12%] w-[27%] md:max-xl:right-0" />
          </div>
          <div>
            <h1 className={`${HEADLINE} max-w-[12ch] text-[length:clamp(1.875rem,9vw,2.5rem)] leading-[0.98] md:text-[length:clamp(2rem,min(11vw,17svh-3.125rem),5rem)] shallow:text-[length:clamp(1.875rem,5vw,3.25rem)]`}>{t.hero}</h1>
            <p className="mt-3 max-w-[26rem] text-[1.125rem] max-md:sr-only shallow:sr-only">{t.tagline}</p>
            <p className={`${TODAY} max-md:hidden shallow:hidden`}>
              <Suspense fallback={<span>&nbsp;</span>}>
                <TodayLine locale={locale} />
              </Suspense>
            </p>
          </div>
          <p className={`${TODAY} order-last col-span-full text-[0.9375rem] md:hidden shallow:block`}>
            <Suspense fallback={<span>&nbsp;</span>}>
              <TodayLine locale={locale} />
            </Suspense>
          </p>
        </section>

        <ul className="grid gap-3 md:grid-cols-[1.35fr_1fr] md:gap-4 shallow:contents">
          <li className="md:col-span-2 shallow:col-span-1">
            <Link href={ROUTES[locale].path} className={`${CARD} block p-4 pb-5 md:px-9 md:pt-8 md:pb-7 shallow:pt-3 md:shallow:p-6`}>
              <PathArt />
              <span className={`${CARD_TEXT} max-md:pr-20 max-md:min-[24rem]:pr-24 md:w-[min(48%,27rem)] md:max-[52rem]:landscape:w-88 md:shallow:w-auto md:shallow:pr-32`}>
                <span className={`${MODE_NAME} md:text-[3rem] md:shallow:text-[2.5rem]`}>{t.path.name}</span>
                <span className={`${CARD_BLURB} text-[0.9375rem] leading-snug md:hidden shallow:leading-tight md:shallow:block md:shallow:text-[1.0625rem]`}>{t.path.blurbShort}</span>
                <span className={`${CARD_BLURB} text-[1.125rem] max-md:hidden shallow:hidden`}>{t.path.blurb}</span>
              </span>
              <span className="relative flex flex-col md:mt-1 md:text-[1.125rem]">
                <Suspense fallback={<span className={CARD_CTA}>{t.path.start}</span>}>
                  <PathStatus locale={locale} />
                </Suspense>
              </span>
            </Link>
          </li>
          {MODES.map((mode) => (
            <li key={mode} className="max-md:shallow:col-span-full">
              <Link href={ROUTES[locale][mode]} className={`${CARD} grid grid-cols-[1fr_auto] grid-rows-[1fr_auto] gap-x-3 p-4 pb-5 md:p-7`}>
                <span className={CARD_TEXT}>
                  <span className={`${MODE_NAME} md:text-[2rem]`}>{t.modes[mode].name}</span>
                  <span className={`${CARD_BLURB} text-[0.9375rem] leading-snug md:hidden`}>{t.modes[mode].blurbShort}</span>
                  <span className={`${CARD_BLURB} max-md:hidden`}>{t.modes[mode].blurb}</span>
                </span>
                {/* The button takes a row of its own while the card is narrow, so its label fits on one line. */}
                <span className="col-start-1 -col-end-1 row-start-2 flex flex-col xl:col-end-2">
                  <Suspense fallback={<PlayButton locale={locale} />}>
                    <ModeStatus locale={locale} mode={mode} />
                  </Suspense>
                </span>
                <ModeArt mode={mode} />
              </Link>
            </li>
          ))}
        </ul>
      </div>

      <UnlockNotice locale={locale} className="mt-3 max-w-[26rem] md:mt-4" />

      <ul className="mt-3 grid grid-cols-2 gap-3 md:mt-4 md:grid-cols-[1fr_1fr_1.3fr] md:gap-4">
        {PERSONAL.map((page) => (
          <li key={page} className={`min-w-0 ${page === "profile" ? "col-span-2 md:col-span-1" : ""}`}>
            <Link href={ROUTES[locale][page]} className={`${CARD} flex gap-x-3.5 gap-y-2 p-4 sm:p-5 ${page === "profile" ? "" : "max-sm:flex-col"}`}>
              <PersonalArt page={page} />
              <span className={CARD_TEXT}>
                <span className={CARD_TITLE}>{t[page].name}</span>
                {/* The line of progress below says enough on a phone. */}
                <span className={`${CARD_BLURB} max-sm:sr-only`}>{t[page].blurb}</span>
                <Suspense fallback={null}>
                  {page === "profile" ? <ProfileStatus locale={locale} /> : <PersonalStatus locale={locale} page={page} />}
                </Suspense>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {GROUPS_ENABLED && (
        <div className="mt-3 md:mt-4">
          <GroupsCard locale={locale} />
        </div>
      )}

      <div className="mt-3 md:mt-4">
        <Suspense fallback={null}>
          <StreakBox locale={locale} />
        </Suspense>
      </div>
      <p className="mt-4 text-[0.875rem] text-muted max-md:hidden">{t.dayTurns}</p>
    </div>
  );
}
