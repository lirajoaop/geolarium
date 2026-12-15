"use client";

import Link from "next/link";
import { CONTENT, ROUTES, type Page } from "@/content";
import type { Locale } from "@/engine/types";
import { updateProfile, useProfile } from "@/lib/profile";
import { standingOf, titleName } from "@/lib/standing";
import { useProgress } from "@/lib/store";
import { TEXT_LINK } from "./styles";

/**
 * Titles unlocked and levels reached since the player last saw them. Answers
 * only join the log when a round or question ends, so this shows up at the
 * end of a round, on whichever page it was played. Closing it, or opening the
 * profile, marks everything as seen.
 */
export function UnlockNotice({ locale, page }: { locale: Locale; page: Page }) {
  const t = CONTENT[locale];
  const progress = useProgress();
  const profile = useProfile();
  if (!progress || !profile || page === "profile") return null;
  const { level, titles } = standingOf(progress);
  const earned = titles.filter((s) => s.earned);
  const seenTitles = new Set(profile.seen?.titles ?? []);
  const fresh = earned.filter((s) => !seenTitles.has(s.title.id));
  // On the first look there is no level to compare with, only titles.
  const levelUp = profile.seen && level.level > profile.seen.level ? level.level : null;
  if (!fresh.length && !levelUp) return null;

  const markSeen = () =>
    updateProfile((p) => ({ ...p, seen: { titles: earned.map((s) => s.title.id), level: level.level } }));

  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center px-4">
      <section
        role="status"
        className="pointer-events-auto w-full max-w-[26rem] animate-notice-in rounded-[1.25rem] border-2 border-verdete bg-panel p-4 shadow-[0_0.5rem_1.5rem_rgb(0_0_0/0.18)] motion-reduce:animate-none"
      >
        <div className="flex items-start gap-3">
          <svg viewBox="0 0 24 24" className="mt-0.5 size-6 flex-none text-verdete" aria-hidden="true">
            <path
              d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9Z"
              fill="currentColor"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
          <div className="min-w-0 flex-1">
            {levelUp && <p className="font-bold">{t.profile.levelUp(levelUp)}</p>}
            {fresh.length > 0 && (
              <>
                <p className="font-bold">{t.profile.unlocked(fresh.length)}</p>
                <ul className="text-[0.9375rem]">
                  {fresh.slice(0, 3).map((s) => (
                    <li key={s.title.id} className="font-semibold text-verdete">
                      {titleName(t, s.title, profile.gender)}
                    </li>
                  ))}
                  {fresh.length > 3 && <li className="text-muted">+{fresh.length - 3}</li>}
                </ul>
              </>
            )}
            <Link href={ROUTES[locale].profile} className={`${TEXT_LINK} mt-1 inline-block`} onClick={markSeen}>
              {t.profile.seeProfile}
            </Link>
          </div>
          <button
            type="button"
            onClick={markSeen}
            aria-label={t.profile.dismiss}
            className="-mt-2 -mr-2 inline-flex size-11 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-muted hover:bg-paper-deep hover:text-ink"
          >
            <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </section>
    </div>
  );
}
