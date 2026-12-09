"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Content } from "@/content";
import { msUntilNextDay } from "@/engine/daily";
import { roundOutcome } from "@/engine/overtime";
import { overtimeGuesses, type Round } from "@/engine/round";

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

type Props = {
  round: Round;
  /** The mode's guess limit, past which a win counts as overtime. */
  limit: number;
  score: number;
  shareText: string;
  lobbyHref: string;
  /** When the country comes back in practice, and where practice is. */
  practice?: { when: string; href: string };
  t: Content["result"];
};

/** End of round: outcome, score, share button and the wait for tomorrow. */
export function ResultPanel({ round, limit, score, shareText, lobbyHref, practice, t }: Props) {
  const [left, setLeft] = useState(() => msUntilNextDay(new Date()));
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setLeft(msUntilNextDay(new Date())), 1000);
    return () => clearInterval(timer);
  }, []);

  async function share() {
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ text: shareText });
        return;
      } catch {
        // Cancelled or unsupported: fall back to the clipboard.
      }
    }
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {}
  }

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
      className={`rounded-[1.25rem] border-2 bg-panel p-5 ${won ? "border-verdete" : "border-line"}`}
      aria-live="polite"
    >
      <h2 className="text-[1.75rem] font-extrabold">{won ? (outcome === "won" ? t.won : t.overtime) : t.lost}</h2>
      <p className="text-muted">{meta.join(" · ")}</p>
      <pre className="my-3 font-[inherit] text-xl leading-[1.3] whitespace-pre-wrap" aria-hidden="true">
        {shareText.split("\n").slice(1, -1).join("\n")}
      </pre>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="button-primary" onClick={share}>
          {copied ? t.copied : t.share}
        </button>
        <Link href={lobbyHref} className="button-quiet">
          {t.back}
        </Link>
      </div>
      <p className="mt-3 text-[0.9375rem] text-muted">
        {t.next}{" "}
        <time suppressHydrationWarning className="font-bold text-ink tabular-nums">
          {formatCountdown(left)}
        </time>
      </p>
      {practice && (
        <p className="mt-2 text-[0.9375rem]">
          {t.practiceNote(practice.when)}{" "}
          <Link href={practice.href} className="text-link">
            {t.practiceLink}
          </Link>
        </p>
      )}
    </section>
  );
}
