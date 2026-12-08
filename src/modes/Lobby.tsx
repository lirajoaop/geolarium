import Link from "next/link";
import { Suspense } from "react";
import { CONTENT, ROUTES, type PlayableMode } from "@/content";
import type { Locale } from "@/engine/types";
import { LogoMark } from "@/ui/Logo";
import { ModeStatus, StreakBox, TodayLine } from "./LobbyStatus";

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

      <Suspense fallback={null}>
        <StreakBox locale={locale} />
      </Suspense>
      <p className="day-note">{t.dayTurns}</p>
    </div>
  );
}
