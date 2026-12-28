import { Suspense } from "react";
import { CONTENT, type PlayableMode } from "@/content";
import type { Locale } from "@/engine/types";
import { InfoTip } from "@/ui/InfoTip";
import { Shell } from "@/ui/Shell";
import { PAGE_TITLE } from "@/ui/styles";
import { ReachDestination } from "./ReachDestination";

type Props = {
  locale: Locale;
  mode: PlayableMode;
  /** The mode's own game. Imported here, each mode would download the other's too. */
  children: React.ReactNode;
};

/** A daily mode page: the title is server-rendered, the game only in the browser. */
export function ModePage({ locale, mode, children }: Props) {
  const t = CONTENT[locale];
  return (
    <Shell locale={locale} page={mode}>
      <div className="relative flex items-baseline gap-2.5">
        <h1 className={PAGE_TITLE}>{t.modes[mode].name}</h1>
        {/* On a phone the intro waits here, so the stage and the field fit above the keyboard. */}
        <InfoTip label={t.hotcold.about} text={t[mode].intro} />
      </div>
      <Suspense fallback={<p className="text-muted">{t.loading}</p>}>{children}</Suspense>
      <ReachDestination place={mode} />
    </Shell>
  );
}
