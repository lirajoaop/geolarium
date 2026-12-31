import { Suspense } from "react";
import { CONTENT } from "@/content";
import type { Locale } from "@/engine/types";
import { Shell } from "@/ui/Shell";
import { PAGE_TITLE } from "@/ui/styles";
import { DailyClimb, FreeClimb } from "./PathMode";
import { ReachDestination } from "./ReachDestination";

/** The climb of the day or the free one. The title is server-rendered, until the game with a title of its own opens in the browser. */
export function PathPage({ locale, page }: { locale: Locale; page: "path" | "pathFree" }) {
  const { path } = CONTENT[locale];
  const { name, intro } = page === "path" ? path : path.free;
  return (
    <Shell locale={locale} page={page}>
      <Suspense
        fallback={
          <>
            <h1 className={PAGE_TITLE}>{name}</h1>
            <p className="max-w-[38rem]">{intro}</p>
          </>
        }
      >
        {page === "path" ? <DailyClimb locale={locale} /> : <FreeClimb locale={locale} />}
      </Suspense>
      {page === "path" && <ReachDestination place="path" />}
    </Shell>
  );
}
