"use client";

import Link from "next/link";
import { CONTENT, ROUTES } from "@/content";
import type { Locale } from "@/engine/types";
import { Detour, DETOUR_TITLE } from "./Detour";
import { BUTTON_PRIMARY, BUTTON_QUIET } from "./styles";

/** What shows in place of a page that failed to render. */
export function Crash({ locale, retry }: { locale: Locale; retry: () => void }) {
  const t = CONTENT[locale];
  return (
    <Detour>
      <div role="alert">
        <h1 className={DETOUR_TITLE}>{t.crash.title}</h1>
        <p className="mt-3 text-muted">{t.crash.text}</p>
      </div>
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" className={BUTTON_PRIMARY} onClick={() => retry()}>
          {t.crash.retry}
        </button>
        <Link href={ROUTES[locale].lobby} className={BUTTON_QUIET}>
          {t.lost.home}
        </Link>
      </div>
    </Detour>
  );
}
