"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Content } from "@/content";
import { msUntilNextDay } from "@/engine/daily";
import type { Round } from "@/engine/round";

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

type Props = {
  round: Round;
  score: number;
  shareText: string;
  lobbyHref: string;
  /** When the country comes back in practice, and where practice is. */
  practice?: { when: string; href: string };
  t: Content["result"];
};

/** End of round: outcome, score, share button and the wait for tomorrow. */
export function ResultPanel({ round, score, shareText, lobbyHref, practice, t }: Props) {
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

  const won = round.status === "won";
  return (
    <section className={`result-panel ${won ? "is-won" : "is-lost"}`} aria-live="polite">
      <h2 className="result-title">{won ? t.won : t.lost}</h2>
      <p className="result-meta">
        {t.guesses(round.guesses.length)}
        {won ? ` · ${t.score(score)}` : ""}
      </p>
      <pre className="result-grid" aria-hidden="true">
        {shareText.split("\n").slice(1, -1).join("\n")}
      </pre>
      <div className="result-actions">
        <button type="button" className="button-primary" onClick={share}>
          {copied ? t.copied : t.share}
        </button>
        <Link href={lobbyHref} className="button-quiet">
          {t.back}
        </Link>
      </div>
      <p className="result-next">
        {t.next} <time suppressHydrationWarning>{formatCountdown(left)}</time>
      </p>
      {practice && (
        <p className="result-practice">
          {t.practiceNote(practice.when)}{" "}
          <Link href={practice.href} className="text-link">
            {t.practiceLink}
          </Link>
        </p>
      )}
    </section>
  );
}
