import { Suspense } from "react";
import { CONTENT, type PlayableMode } from "@/content";
import type { Locale } from "@/engine/types";
import { InfoTip } from "@/ui/InfoTip";
import { Shell } from "@/ui/Shell";
import { PAGE_TITLE } from "@/ui/styles";
import Flag from "./Flag";
import HotCold from "./HotCold";
import { ReachDestination } from "./ReachDestination";

/** A daily mode page: the title is server-rendered, the game only in the browser. */
export function ModePage({ locale, mode }: { locale: Locale; mode: PlayableMode }) {
  const t = CONTENT[locale];
  const Game = mode === "hotcold" ? HotCold : Flag;
  return (
    <Shell locale={locale} page={mode}>
      <div className="relative flex items-baseline gap-2.5">
        <h1 className={PAGE_TITLE}>{t.modes[mode].name}</h1>
        {/* On a phone the Hot/Cold intro waits here, so the globe and the field fit above the keyboard. */}
        {mode === "hotcold" && <InfoTip label={t.hotcold.about} text={t.hotcold.intro} />}
      </div>
      <Suspense fallback={<p className="text-muted">{t.loading}</p>}>
        <Game locale={locale} />
      </Suspense>
      <ReachDestination place={mode} />
    </Shell>
  );
}
