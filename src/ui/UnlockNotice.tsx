"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CONTENT, ROUTES } from "@/content";
import type { Locale } from "@/engine/types";
import { updateProfile, useProfile } from "@/lib/profile";
import { standingOf, titleName } from "@/lib/standing";
import { useProgress } from "@/lib/store";
import { Stamp, stampLines, stampLook } from "./Stamp";
import { TEXT_LINK } from "./styles";

/** How long the notice stays on screen before it counts as seen, in ms. */
const SEEN_MS = 3000;
/** Room of the floating phone menu at the bottom of the screen, in px: a notice behind it is not seen. */
const MENU_ROOM = 88;
/** Titles named before the rest become a number. */
const NAMED = 3;

/** Titles unlocked and levels reached since the player last saw them, or null when there are none. */
function useUnlocked() {
  const progress = useProgress();
  const profile = useProfile();
  if (!progress || !profile) return null;
  const { level, titles } = standingOf(progress);
  const seenTitles = new Set(profile.seen?.titles ?? []);
  const earned = titles.filter((s) => s.earned).map((s) => s.title);
  const fresh = earned.filter((title) => !seenTitles.has(title.id));
  // On the first look there is no level to compare with, only titles.
  const levelUp = profile.seen !== null && level.level > profile.seen.level;
  if (!fresh.length && !levelUp) return null;
  return { fresh, levelUp, seen: { titles: earned.map((title) => title.id), level: level.level } };
}

type Unlocked = NonNullable<ReturnType<typeof useUnlocked>>;

/**
 * What the player has just unlocked, in the flow of the page so it never covers
 * the game: each game screen draws it where a round or a session ends. Once it
 * has been on screen for a moment it counts as seen: it stays until the player
 * moves on, and does not come back.
 */
export function UnlockNotice({ locale, className = "" }: { locale: Locale; className?: string }) {
  const t = CONTENT[locale];
  const gender = useProfile()?.gender ?? "neutral";
  const unlocked = useUnlocked();
  /** Already seen, and still on screen. */
  const [kept, setKept] = useState<Unlocked | null>(null);
  const root = useRef<HTMLElement>(null);
  const shown = unlocked ?? kept;

  function markSeen(keep: boolean) {
    setKept(keep ? unlocked : null);
    if (unlocked) updateProfile((p) => ({ ...p, seen: unlocked.seen }));
  }
  const onSeen = useEffectEvent(() => markSeen(true));

  const news = unlocked ? `${unlocked.seen.level} ${unlocked.seen.titles.join(" ")}` : null;
  useEffect(() => {
    if (!news || !root.current) return;
    let timer: number | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        window.clearTimeout(timer);
        if (entries.at(-1)?.isIntersecting) timer = window.setTimeout(onSeen, SEEN_MS);
      },
      { threshold: 0.6, rootMargin: `0px 0px -${MENU_ROOM}px` },
    );
    observer.observe(root.current);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [news]);

  // Next.js keeps the page the player leaves: what was seen there is gone when they return.
  useEffect(() => () => setKept(null), []);

  if (!shown) return null;
  const { fresh, levelUp, seen } = shown;
  const names = fresh.slice(0, NAMED).map((title) => titleName(t, title, gender));

  return (
    <section
      ref={root}
      role="status"
      className={`flex animate-notice-in items-center gap-3 rounded-[1.25rem] border border-glass-edge bg-panel py-2.5 pl-3 motion-reduce:animate-none ${className}`}
    >
      <Stamp
        lines={fresh.length ? stampLines(names[0]) : [t.profile.level(seen.level)]}
        look={fresh.length ? stampLook(fresh[0]) : 0}
        className="size-16 flex-none animate-stamp motion-reduce:animate-none"
      />
      <div className="min-w-0 flex-1 text-[0.9375rem] leading-[1.35]">
        {levelUp && <p className="font-bold">{t.profile.levelUp(seen.level)}</p>}
        {fresh.length > 0 && (
          <>
            <p className="font-bold">{t.profile.unlocked(fresh.length)}</p>
            <p className="font-semibold text-verdete">
              {names.join(", ")}
              {fresh.length > NAMED && <span className="text-muted"> +{fresh.length - NAMED}</span>}
            </p>
          </>
        )}
        <Link href={ROUTES[locale].profile} className={`${TEXT_LINK} inline-block py-0.5`} onClick={() => markSeen(false)}>
          {t.profile.seeProfile}
        </Link>
      </div>
      <button
        type="button"
        onClick={() => markSeen(false)}
        aria-label={t.profile.dismiss}
        className="inline-flex size-11 flex-none cursor-pointer items-center justify-center self-start rounded-full border-0 bg-transparent text-muted hover:bg-paper-deep hover:text-ink"
      >
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
    </section>
  );
}
