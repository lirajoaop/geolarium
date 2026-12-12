"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { use, useMemo, useState } from "react";
import { browser } from "react-dom";
import { CONTENT, ROUTES } from "@/content";
import { atlasTone, atlasTotals, dailyOutcome, facetCount, FULL_TONE, type AtlasTone, type AtlasView } from "@/engine/atlas";
import { cardKey } from "@/engine/progress";
import { TRAINABLE_FACETS, trainingQueue } from "@/engine/training";
import { FACETS, type Locale } from "@/engine/types";
import type { GlobeDot } from "@/globe/Globe";
import { useToday } from "@/lib/daily-round";
import { countries, countryByNumeric, countryIds, getCountry, lngLat, needsDot } from "@/lib/game-data";
import { useProgress } from "@/lib/store";
import { GLOBE_LOADING } from "@/globe/styles";
import { BUTTON_PRIMARY, BUTTON_QUIET, SWATCH } from "@/ui/styles";

const Globe = dynamic(() => import("@/globe/Globe"), {
  ssr: false,
  loading: () => <div className={GLOBE_LOADING} />,
});

const VIEWS: readonly AtlasView[] = ["all", ...FACETS];
const LEGEND_SWATCH = `${SWATCH} size-3.5`;
const VIEW_COUNT = "text-[0.8125rem] tabular-nums opacity-85";
const TONE_COLOR: Record<Exclude<AtlasTone, null>, string> = {
  0: "var(--atlas-learning)",
  1: "var(--atlas-1)",
  2: "var(--atlas-2)",
  3: "var(--atlas-3)",
};

/** The player's globe, painted by what they have mastered in one facet or all of them. */
export default function Atlas({ locale }: { locale: Locale }) {
  use(browser("The atlas is drawn from progress saved in this browser."));
  const t = CONTENT[locale];
  const today = useToday();
  const progress = useProgress();
  const [view, setView] = useState<AtlasView>("all");
  const cards = useMemo(() => progress?.cards ?? {}, [progress]);
  const viewName = view === "all" ? t.atlas.all : t.facets[view];

  const { fills, dots, mastered, learning } = useMemo(() => {
    const fills = new Map<string, string>();
    const dots: GlobeDot[] = [];
    const mastered: { id: string; tone: AtlasTone }[] = [];
    const learning: { id: string; tone: AtlasTone }[] = [];
    for (const country of countries) {
      const tone = atlasTone(cards, country.id, view);
      if (tone === null) continue;
      const color = TONE_COLOR[tone];
      fills.set(country.numeric, color);
      if (needsDot(country)) dots.push({ lnglat: lngLat(country), color, numeric: country.numeric });
      (tone > 0 ? mastered : learning).push({ id: country.id, tone });
    }
    const byName = (a: { id: string }, b: { id: string }) =>
      getCountry(a.id).name[locale].localeCompare(getCountry(b.id).name[locale], locale);
    return { fills, dots, mastered: mastered.sort(byName), learning: learning.sort(byName) };
  }, [cards, view, locale]);

  const totals = atlasTotals(cards, countryIds);
  const due = trainingQueue(cards, today, TRAINABLE_FACETS).length;

  /**
   * What follows a country's name: how many of the four are mastered, or, in a
   * single facet, how the daily went and where practice has taken it.
   */
  function detail(id: string, tone: AtlasTone): string {
    if (view === "all") return t.atlas.facetsOf(tone ?? 0);
    const outcome = progress ? dailyOutcome(progress.daily, id, view) : null;
    const practice = tone === FULL_TONE ? t.atlas.legendMastered : t.atlas.box(cards[cardKey(id, view)]?.box ?? 1);
    return outcome ? `${t.atlas.daily[outcome]} · ${practice}` : practice;
  }

  return (
    <div className="grid grid-cols-1 gap-5 split:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] split:items-start">
      <div className="split:sticky split:top-4">
        <Globe
          fills={fills}
          dots={dots}
          focus={null}
          label={t.atlas.globeLabel(viewName, mastered.length)}
          nameOf={(numeric) => {
            const country = countryByNumeric.get(numeric);
            if (!country) return null;
            const tone = atlasTone(cards, country.id, view);
            const name = country.name[locale];
            return tone === null ? name : t.atlas.tapped(name, detail(country.id, tone));
          }}
          zoomInLabel={t.globe.zoomIn}
          zoomOutLabel={t.globe.zoomOut}
        />
        <ul className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-[0.8125rem] text-muted *:inline-flex *:items-center *:gap-1.5" aria-label={viewName}>
          <li>
            <span className={LEGEND_SWATCH} style={{ background: "var(--land)" }} aria-hidden="true" />
            {t.atlas.legendUnseen}
          </li>
          <li>
            <span className={LEGEND_SWATCH} style={{ background: TONE_COLOR[0] }} aria-hidden="true" />
            {t.atlas.legendLearning}
          </li>
          {view === "all" ? (
            ([1, 2, 3] as const).map((n) => (
              <li key={n}>
                <span className={LEGEND_SWATCH} style={{ background: TONE_COLOR[n] }} aria-hidden="true" />
                {t.atlas.legendFacets(n)}
              </li>
            ))
          ) : (
            <li>
              <span className={LEGEND_SWATCH} style={{ background: TONE_COLOR[FULL_TONE] }} aria-hidden="true" />
              {t.atlas.legendMastered}
            </li>
          )}
        </ul>
        <p className="mt-2 text-center text-[0.8125rem] text-muted pointer-coarse:hidden">{t.globe.hint}</p>
      </div>

      <div>
        <p className="mb-3 text-muted">{t.atlas.intro}</p>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-1.5" role="group" aria-label={t.atlas.viewsLabel}>
          {VIEWS.map((v) => {
            const locked = v !== "all" && !TRAINABLE_FACETS.includes(v);
            const count = v === "all" || locked ? null : facetCount(cards, countryIds, v);
            return (
              <button
                key={v}
                type="button"
                className="flex min-h-12 cursor-pointer flex-col items-start gap-0.5 rounded-xl border-[1.5px] border-line-strong bg-panel px-3 py-2 text-left text-ink enabled:hover:border-ink aria-pressed:border-verdete aria-pressed:bg-verdete aria-pressed:text-on-verdete disabled:cursor-not-allowed disabled:border-dashed disabled:text-muted"
                aria-pressed={view === v}
                disabled={locked}
                onClick={() => setView(v)}
              >
                <span className="font-bold">{v === "all" ? t.atlas.all : t.facets[v]}</span>
                {count && <span className={VIEW_COUNT}>{t.atlas.count(count.mastered, countryIds.length)}</span>}
                {locked && (
                  <span className={`${VIEW_COUNT} inline-flex items-center gap-1`}>
                    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                      <rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" />
                      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
                    </svg>
                    {t.atlas.soon}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {totals.played === 0 ? (
          <p className="mt-4 text-muted">{t.atlas.empty}</p>
        ) : (
          <p className="mt-4 font-semibold">{t.atlas.totals(totals.facetsMastered, totals.played)}</p>
        )}

        <Link href={ROUTES[locale].practice} className={`${due ? BUTTON_PRIMARY : BUTTON_QUIET} mt-4 mb-1 w-full`}>
          {t.atlas.cta(due)}
        </Link>

        {[
          { title: t.atlas.masteredList, list: mastered },
          { title: t.atlas.learningList, list: learning },
        ].map(
          ({ title, list }) =>
            list.length > 0 && (
              <section key={title} aria-label={`${title} · ${viewName}`}>
                <h2 className="mt-3 mb-2 text-[0.9375rem] font-bold text-muted">
                  {title} · {list.length}
                </h2>
                <ul className="grid gap-1">
                  {list.map(({ id, tone }) => (
                    <li key={id} className="flex items-center gap-3 rounded-xl bg-panel px-3 py-2">
                      <span className={`${SWATCH} size-5`} style={{ background: TONE_COLOR[tone ?? 0] }} aria-hidden="true" />
                      <span className="flex-1 font-semibold">{getCountry(id).name[locale]}</span>
                      <span className="text-[0.9375rem] whitespace-nowrap text-muted tabular-nums">{detail(id, tone)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ),
        )}
      </div>
    </div>
  );
}
