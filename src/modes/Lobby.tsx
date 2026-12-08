import Link from "next/link";
import { Suspense } from "react";
import { CONTENT, ROUTES, type PlayableMode } from "@/content";
import type { Locale } from "@/engine/types";
import { LogoMark } from "@/ui/Logo";
import { ModeStatus, PersonalStatus, StreakBox, TodayLine } from "./LobbyStatus";

const MODES: PlayableMode[] = ["hotcold", "flag"];

/** Small drawings that say what each mode is about at a glance. */
function ModeArt({ mode }: { mode: PlayableMode }) {
  if (mode === "hotcold") {
    return (
      <svg viewBox="0 0 64 64" className="mode-art" aria-hidden="true">
        <circle cx="32" cy="32" r="27" fill="var(--ocean)" />
        <circle cx="38" cy="27" r="9" fill="oklch(0.5 0.19 18)" />
        <circle cx="22" cy="40" r="6" fill="oklch(0.83 0.13 85)" />
        <circle cx="45" cy="45" r="4.5" fill="oklch(0.76 0.035 285)" />
        <circle cx="32" cy="32" r="27" fill="none" stroke="var(--ink)" strokeWidth="2.5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" className="mode-art" aria-hidden="true">
      <rect x="6" y="14" width="52" height="36" rx="3" fill="var(--paper-deep)" />
      <rect x="6" y="14" width="17.33" height="18" fill="var(--verdete)" />
      <rect x="40.67" y="32" width="17.33" height="18" fill="oklch(0.7 0.18 50)" />
      <rect x="6" y="14" width="52" height="36" rx="3" fill="none" stroke="var(--ink)" strokeWidth="2.5" />
      <path d="M23.33 14v36M40.67 14v36M6 32h52" stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="2 3" />
    </svg>
  );
}

/** Drawings of the atlas (a globe with known lands) and practice (Leitner boxes). */
function PersonalArt({ page }: { page: "atlas" | "practice" }) {
  if (page === "atlas") {
    return (
      <svg viewBox="0 0 48 48" className="personal-art" aria-hidden="true">
        <circle cx="24" cy="24" r="20" fill="var(--ocean)" />
        <path d="M14 15c5-3 10-1 11 3s-3 6-7 7-6-6-4-10Z" fill="var(--atlas-4)" />
        <path d="M27 29c4-1 8 1 8 4s-4 5-7 4-4-7-1-8Z" fill="var(--atlas-2)" />
        <path d="M30 12c3 0 6 2 5 4s-5 1-6-1 0-3 1-3Z" fill="var(--atlas-learning)" />
        <circle cx="24" cy="24" r="20" fill="none" stroke="var(--ink)" strokeWidth="2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 48 48" className="personal-art" aria-hidden="true">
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
    <div className="lobby">
      <section className="hero">
        <LogoMark size={88} className="hero-mark" />
        <h1 className="hero-title">{t.tagline}</h1>
        <p className="hero-day">
          <Suspense fallback={<span>&nbsp;</span>}>
            <TodayLine locale={locale} />
          </Suspense>
        </p>
      </section>

      <ul className="mode-cards">
        {MODES.map((mode) => (
          <li key={mode}>
            <Link href={ROUTES[locale][mode]} className={`mode-card mode-${mode}`}>
              <ModeArt mode={mode} />
              <span className="mode-text">
                <span className="mode-name">{t.modes[mode].name}</span>
                <span className="mode-blurb">{t.modes[mode].blurb}</span>
                <Suspense fallback={<span className="mode-cta">{t.card.play}</span>}>
                  <ModeStatus locale={locale} mode={mode} />
                </Suspense>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <ul className="personal-cards">
        {(["atlas", "practice"] as const).map((page) => (
          <li key={page}>
            <Link href={ROUTES[locale][page]} className="personal-card">
              <PersonalArt page={page} />
              <span className="mode-text">
                <span className="personal-name">{t[page].name}</span>
                <span className="mode-blurb">{t[page].blurb}</span>
                <Suspense fallback={null}>
                  <PersonalStatus locale={locale} page={page} />
                </Suspense>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <Suspense fallback={null}>
        <StreakBox locale={locale} />
      </Suspense>
      <p className="day-note">{t.dayTurns}</p>
    </div>
  );
}
