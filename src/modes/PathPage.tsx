import { Suspense } from "react";
import { CONTENT } from "@/content";
import type { Locale } from "@/engine/types";
import { Shell } from "@/ui/Shell";
import { PAGE_TITLE } from "@/ui/styles";
import PathMode from "./PathMode";

/** The title is server-rendered, until the game with a title of its own opens in the browser. */
export function PathPage({ locale }: { locale: Locale }) {
  const t = CONTENT[locale];
  return (
    <Shell locale={locale} page="path">
      <Suspense
        fallback={
          <>
            <h1 className={PAGE_TITLE}>{t.path.name}</h1>
            <p className="max-w-[38rem]">{t.path.intro}</p>
          </>
        }
      >
        <PathMode locale={locale} />
      </Suspense>
    </Shell>
  );
}
