import { Suspense } from "react";
import { CONTENT } from "@/content";
import type { Locale } from "@/engine/types";
import { Shell } from "@/ui/Shell";
import Atlas from "./Atlas";
import Practice from "./Practice";

/** Atlas and practice pages: the title is server-rendered, the player's progress only in the browser. */
export function PersonalPage({ locale, page }: { locale: Locale; page: "atlas" | "practice" }) {
  const t = CONTENT[locale];
  const Screen = page === "atlas" ? Atlas : Practice;
  return (
    <Shell locale={locale} page={page}>
      <h1 className="mode-title">{t[page].name}</h1>
      <Suspense fallback={<p className="loading-note">{t.loading}</p>}>
        <Screen locale={locale} />
      </Suspense>
    </Shell>
  );
}
