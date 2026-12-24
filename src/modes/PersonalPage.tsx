import { Suspense } from "react";
import { CONTENT } from "@/content";
import type { Locale } from "@/engine/types";
import { Shell } from "@/ui/Shell";
import Atlas from "./Atlas";
import FreePlay from "./FreePlay";
import Practice from "./Practice";
import Profile from "./Profile";

const SCREENS = { atlas: Atlas, practice: Practice, free: FreePlay, profile: Profile };

/** Atlas, practice, free play and profile: the title is server-rendered, the player's progress only in the browser. */
export function PersonalPage({ locale, page }: { locale: Locale; page: keyof typeof SCREENS }) {
  const t = CONTENT[locale];
  const Screen = SCREENS[page];
  return (
    <Shell locale={locale} page={page}>
      {/* On the profile the nickname is what shows large. */}
      <h1 className={page === "profile" ? "sr-only" : "mt-1 mb-3 text-[1.75rem] font-semibold"}>{t[page].name}</h1>
      <Suspense fallback={<p className="text-muted">{t.loading}</p>}>
        <Screen locale={locale} />
      </Suspense>
    </Shell>
  );
}
