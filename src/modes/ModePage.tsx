import { Suspense } from "react";
import { CONTENT, type PlayableMode } from "@/content";
import type { Locale } from "@/engine/types";
import { InfoTip } from "@/ui/InfoTip";
import { Shell } from "@/ui/Shell";
import Flag from "./Flag";
import HotCold from "./HotCold";

/** A daily mode page: the title is server-rendered, the game only in the browser. */
export function ModePage({ locale, mode }: { locale: Locale; mode: PlayableMode }) {
  const t = CONTENT[locale];
  const Game = mode === "hotcold" ? HotCold : Flag;
  return (
    <Shell locale={locale} page={mode}>
      <div className="mode-heading">
        <h1 className="mode-title">{t.modes[mode].name}</h1>
        {/* On a phone the Hot/Cold intro waits here, so the globe and the field fit above the keyboard. */}
        {mode === "hotcold" && <InfoTip label={t.hotcold.about} text={t.hotcold.intro} />}
      </div>
      <Suspense fallback={<p className="loading-note">{t.loading}</p>}>
        <Game locale={locale} />
      </Suspense>
    </Shell>
  );
}
