"use client";

import { CONTENT, ROUTES } from "@/content";
import type { Locale } from "@/engine/types";
import { Detour, DETOUR_TITLE } from "./Detour";
import { BUTTON_PRIMARY, BUTTON_QUIET } from "./styles";

/**
 * What shows in place of a page that failed to render. Both ways out load the
 * page again: React keeps a failed download of the globe, so rendering once
 * more would fail the same way, and a link to the page itself would do nothing.
 */
export function Crash({ locale }: { locale: Locale }) {
  const t = CONTENT[locale];
  return (
    <Detour>
      <div role="alert">
        <h1 className={DETOUR_TITLE}>{t.crash.title}</h1>
        <p className="mt-3 text-muted">{t.crash.text}</p>
      </div>
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" className={BUTTON_PRIMARY} onClick={() => window.location.reload()}>
          {t.crash.retry}
        </button>
        <a href={ROUTES[locale].lobby} className={BUTTON_QUIET}>
          {t.lost.home}
        </a>
      </div>
    </Detour>
  );
}
