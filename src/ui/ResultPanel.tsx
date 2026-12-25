"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Content } from "@/content";
import type { BoxStep } from "@/engine/events";
import { msUntilNextDay } from "@/engine/daily";
import { roundOutcome } from "@/engine/overtime";
import { overtimeGuesses, type Round } from "@/engine/round";
import { BoxClimb } from "@/ui/BoxClimb";
import { Stamp } from "@/ui/Stamp";
import { BUTTON_PRIMARY, BUTTON_QUIET, GLASS, HEADLINE, TEXT_LINK } from "@/ui/styles";

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

/** A daily round shares its squares and counts down to tomorrow. */
type Daily = { kind: "daily"; shareText: string; lobbyHref: string };
/** A free round goes straight on to the next country. */
type Free = { kind: "free"; onNext: () => void; nextLabel: string; backHref: string; backLabel: string };

type Props = {
  round: Round;
  /** The mode's guess limit, past which a win counts as overtime. */
  limit: number;
  score: number;
  play: Daily | Free;
  /** When the country comes back in practice, and where practice is (no link when it's the page's parent). */
  practice?: { when: string; href?: string };
  /** The box the round moved its card to, shown as it climbs. */
  step?: BoxStep | null;
  t: Content["result"];
  climb: Content["climb"];
};

function Countdown({ t }: { t: Content["result"] }) {
  const [left, setLeft] = useState(() => msUntilNextDay(new Date()));
  useEffect(() => {
    const timer = setInterval(() => setLeft(msUntilNextDay(new Date())), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <p className="mt-3 text-[0.9375rem] text-muted">
      {t.next}{" "}
      <time suppressHydrationWarning className="font-bold text-ink tabular-nums">
        {formatCountdown(left)}
      </time>
    </p>
  );
}

function ShareButton({ text, t }: { text: string; t: Content["result"] }) {
  const [copied, setCopied] = useState(false);

  async function share() {
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ text });
        return;
      } catch {
        // Cancelled or unsupported: fall back to the clipboard.
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {}
  }

  return (
    <button type="button" className={BUTTON_PRIMARY} onClick={share}>
      {copied ? t.copied : t.share}
    </button>
  );
}

/** End of round: outcome and score, then sharing and the wait for tomorrow, or the next free round. */
export function ResultPanel({ round, limit, score, play, practice, step = null, t, climb }: Props) {
  const outcome = roundOutcome(round, limit) ?? "gaveUp";
  const won = outcome !== "gaveUp";
  const meta = [
    t.guesses(round.guesses.length),
    ...(outcome === "overtime" ? [t.extra(overtimeGuesses(round, limit))] : []),
    ...(round.hints > 0 ? [t.hints(round.hints)] : []),
    ...(won ? [t.score(score)] : []),
  ];
  return (
    <section
      className={`${GLASS} relative p-5 md:p-6`}
      aria-live="polite"
    >
      {won && (
        <div className="absolute -top-8 right-3 w-28 animate-stamp rounded-full bg-stamp-paper p-1 motion-reduce:animate-none">
          <Stamp lines={t.stamp} look={7} ink="var(--stamp-green)" />
        </div>
      )}
      <h2 className={`${HEADLINE} text-[2rem] leading-[1.04] ${won ? "max-w-[calc(100%-7rem)]" : ""}`}>
        {won ? (outcome === "won" ? t.won : t.overtime) : t.lost}
      </h2>
      <p className="mt-1.5 text-muted">{meta.join(" · ")}</p>
      <BoxClimb step={step} t={climb} />
      {play.kind === "daily" ? (
        <>
          <pre className="my-3 font-[inherit] text-xl leading-[1.3] whitespace-pre-wrap" aria-hidden="true">
            {play.shareText.split("\n").slice(1, -1).join("\n")}
          </pre>
          <div className="flex flex-wrap gap-2">
            <ShareButton text={play.shareText} t={t} />
            <Link href={play.lobbyHref} className={BUTTON_QUIET}>
              {t.back}
            </Link>
          </div>
          <Countdown t={t} />
        </>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {/* Endless rounds: the next one is a keypress away. */}
          <button type="button" className={BUTTON_PRIMARY} autoFocus onClick={play.onNext}>
            {play.nextLabel}
          </button>
          <Link href={play.backHref} className={BUTTON_QUIET}>
            {play.backLabel}
          </Link>
        </div>
      )}
      {practice && (
        <p className="mt-2 text-[0.9375rem]">
          {t.practiceNote(practice.when)}
          {practice.href && (
            <>
              {" "}
              <Link href={practice.href} className={TEXT_LINK}>
                {t.practiceLink}
              </Link>
            </>
          )}
        </p>
      )}
    </section>
  );
}
