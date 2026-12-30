import { Suspense } from "react";
import { CONTENT } from "@/content";
import { FREE_MODES } from "@/engine/free-play";
import type { Locale } from "@/engine/types";
import { InfoTip } from "@/ui/InfoTip";
import { Shell } from "@/ui/Shell";
import { PAGE_TITLE } from "@/ui/styles";

type Props = {
  locale: Locale;
  page: "atlas" | "practice" | "free" | "profile" | "groups";
  /** The page's own screen. Imported here, every page would download the screens of all of them. */
  children: React.ReactNode;
};

/** Atlas, practice, free play, profile and groups: the title is server-rendered, the player's progress only in the browser. */
export function PersonalPage({ locale, page, children }: Props) {
  const t = CONTENT[locale];
  return (
    <Shell locale={locale} page={page}>
      {/* On the profile the nickname is what shows large. */}
      <div className="relative flex items-baseline gap-2.5">
        <h1 className={page === "profile" ? "sr-only" : PAGE_TITLE}>{t[page].name}</h1>
        {/* On a phone the intro waits here, so the game fits the screen. */}
        {page === "practice" && <InfoTip label={t.hotcold.about} text={t.practice.intro} />}
        {page === "atlas" && <InfoTip label={t.hotcold.about} text={`${t.atlas.intro} ${t.atlasPlay.tapHint}`} />}
        {page === "free" && (
          <InfoTip label={t.hotcold.about} text={[t.free.intro, ...FREE_MODES.map((mode) => `${t.modes[mode].name}: ${t[mode].intro}`)].join(" ")} />
        )}
      </div>
      <Suspense fallback={<p className="text-muted">{t.loading}</p>}>{children}</Suspense>
    </Shell>
  );
}
