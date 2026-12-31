"use client";

import Link from "next/link";
import { use } from "react";
import { browser } from "react-dom";
import { CONTENT, ROUTES } from "@/content";
import { openDailies, type Daily } from "@/engine/dailies";
import type { Locale } from "@/engine/types";
import { usePathDays } from "@/lib/path-store";
import { useProgress } from "@/lib/store";
import { useToday } from "@/lib/today";
import { BUTTON_QUIET } from "./styles";

/** Today's challenges still to be finished, or null until the saves are read. */
function useOpenDailies(): Daily[] | null {
  const day = useToday();
  const progress = useProgress();
  const climbs = usePathDays();
  return progress && climbs && openDailies(progress, climbs, day);
}

/** The way to the climb of the day, or home once it is finished. */
export function ClimbOrHome({ locale, home }: { locale: Locale; home: string }) {
  use(browser("Depends on the climbs saved in this browser."));
  const isClimb = useOpenDailies()?.includes("path");
  return (
    <Link href={ROUTES[locale][isClimb ? "path" : "lobby"]} className={BUTTON_QUIET}>
      {isClimb ? CONTENT[locale].path.toToday : home}
    </Link>
  );
}

/** At the end of a climb: the other challenges of today, or the way home when they are all finished. */
export function OtherDailies({ locale }: { locale: Locale }) {
  const t = CONTENT[locale];
  const open = useOpenDailies()?.filter((daily) => daily !== "path") ?? [];
  if (!open.length) {
    return (
      <Link href={ROUTES[locale].lobby} className={`${BUTTON_QUIET} mt-3 w-full no-underline`}>
        {t.result.back}
      </Link>
    );
  }
  return (
    <nav aria-label={t.path.alsoToday} className="mt-3">
      <p className="text-[0.9375rem] font-semibold">{t.path.alsoToday}</p>
      <div className="mt-2 flex flex-wrap gap-2 *:flex-1 *:px-4 *:whitespace-nowrap">
        {open.map((mode) => (
          <Link key={mode} href={ROUTES[locale][mode]} className={`${BUTTON_QUIET} no-underline`}>
            {t.modes[mode].name}
          </Link>
        ))}
      </div>
    </nav>
  );
}
