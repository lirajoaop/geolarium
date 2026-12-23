import Link from "next/link";
import { Suspense } from "react";
import { CONTENT, ROUTES, type PlayableMode } from "@/content";
import type { Locale } from "@/engine/types";
import { LogoMark } from "@/ui/Logo";
import { CARD_CTA } from "@/ui/styles";
import { ModeStatus, PersonalStatus, ProfileStatus, StreakBox, TodayLine } from "./LobbyStatus";

const MODES: PlayableMode[] = ["hotcold", "flag"];
const CARD_TEXT = "flex flex-col gap-1";
const CARD_BLURB = "text-muted";

/** Small drawings that say what each mode is about at a glance. */
function ModeArt({ mode }: { mode: PlayableMode }) {
  if (mode === "hotcold") {
    return (
      <svg viewBox="0 0 64 64" className="size-16 flex-none" aria-hidden="true">
        <circle cx="32" cy="32" r="27" fill="var(--ocean)" />
        <circle cx="38" cy="27" r="9" fill="oklch(0.5 0.19 18)" />
        <circle cx="22" cy="40" r="6" fill="oklch(0.83 0.13 85)" />
        <circle cx="45" cy="45" r="4.5" fill="oklch(0.76 0.035 285)" />
        <circle cx="32" cy="32" r="27" fill="none" stroke="var(--ink)" strokeWidth="2.5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" className="size-16 flex-none" aria-hidden="true">
      <rect x="6" y="14" width="52" height="36" rx="3" fill="var(--paper-deep)" />
      <rect x="6" y="14" width="17.33" height="18" fill="var(--verdete)" />
      <rect x="40.67" y="32" width="17.33" height="18" fill="oklch(0.7 0.18 50)" />
      <rect x="6" y="14" width="52" height="36" rx="3" fill="none" stroke="var(--ink)" strokeWidth="2.5" />
      <path d="M23.33 14v36M40.67 14v36M6 32h52" stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="2 3" />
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
    <div className="mx-auto max-w-[40rem]">
      <section className="pt-8 pb-7">
        <LogoMark size={88} className="mb-5" />
        <h1 className="max-w-[16ch] text-[length:clamp(2.25rem,8vw,3.5rem)] leading-[1.02] font-extrabold text-balance">{t.tagline}</h1>
        <p className="mt-4 min-h-[1.6em] text-[1.0625rem] text-muted first-letter:uppercase">
          <Suspense fallback={<span>&nbsp;</span>}>
            <TodayLine locale={locale} />
          </Suspense>
        </p>
      </section>

      <ul className="grid gap-3">
        {MODES.map((mode) => (
          <li key={mode}>
            <Link href={ROUTES[locale][mode]} className="flex items-start gap-4 rounded-[1.25rem] border-[1.5px] border-line bg-panel p-[1.125rem] hover:border-ink">
              <ModeArt mode={mode} />
              <span className={CARD_TEXT}>
                <span className="font-display tracking-[-0.01em] text-[1.5rem] leading-[1.1] font-bold">{t.modes[mode].name}</span>
                <span className={CARD_BLURB}>{t.modes[mode].blurb}</span>
                <Suspense fallback={<span className={CARD_CTA}>{t.card.play}</span>}>
                  <ModeStatus locale={locale} mode={mode} />
                </Suspense>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <ul className="mt-3 grid gap-3 min-[36rem]:grid-cols-[1fr_1fr]">
        {(["atlas", "practice", "profile"] as const).map((page) => (
          <li key={page} className={page === "profile" ? "min-[36rem]:col-span-2" : undefined}>
            <Link href={ROUTES[locale][page]} className="flex h-full items-start gap-3.5 rounded-[1.25rem] border-[1.5px] border-dashed border-line-strong bg-panel p-4 hover:border-solid hover:border-ink">
              <PersonalArt page={page} />
              <span className={CARD_TEXT}>
                <span className="font-display tracking-[-0.01em] text-[1.25rem] leading-[1.1] font-bold">{t[page].name}</span>
                <span className={CARD_BLURB}>{t[page].blurb}</span>
                <Suspense fallback={null}>
                  {page === "profile" ? <ProfileStatus locale={locale} /> : <PersonalStatus locale={locale} page={page} />}
                </Suspense>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <Suspense fallback={null}>
        <StreakBox locale={locale} />
      </Suspense>
      <p className="mt-4 text-[0.875rem] text-muted">{t.dayTurns}</p>
    </div>
  );
}
