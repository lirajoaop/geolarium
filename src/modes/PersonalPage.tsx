import { Suspense } from "react";
import { CONTENT } from "@/content";
import { FREE_MODES } from "@/engine/free-play";
import type { Locale } from "@/engine/types";
import { InfoTip } from "@/ui/InfoTip";
import { Shell } from "@/ui/Shell";
import { PAGE_TITLE } from "@/ui/styles";
import Atlas from "./Atlas";
import FreePlay from "./FreePlay";
import Groups from "./Groups";
import Practice from "./Practice";
import Profile from "./Profile";

const SCREENS = { atlas: Atlas, practice: Practice, free: FreePlay, profile: Profile, groups: Groups };

/** Atlas, practice, free play, profile and groups: the title is server-rendered, the player's progress only in the browser. */
export function PersonalPage({ locale, page }: { locale: Locale; page: keyof typeof SCREENS }) {
  const t = CONTENT[locale];
  const Screen = SCREENS[page];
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
      <Suspense fallback={<p className="text-muted">{t.loading}</p>}>
        <Screen locale={locale} />
      </Suspense>
    </Shell>
  );
}
