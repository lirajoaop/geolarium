"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { use, useMemo, useState } from "react";
import { browser } from "react-dom";
import { CONTENT, ROUTES } from "@/content";
import { atlasTone, atlasTotals, dailyOutcome, facetCount, type AtlasTone, type AtlasView } from "@/engine/atlas";
import { cardKey } from "@/engine/progress";
import { TRAINABLE_FACETS, trainingQueue } from "@/engine/training";
import { FACETS, type Locale } from "@/engine/types";
import type { GlobeDot } from "@/globe/Globe";
import { useToday } from "@/lib/daily-round";
import { countries, countryByNumeric, countryIds, getCountry, lngLat, needsDot } from "@/lib/game-data";
import { useProgress } from "@/lib/store";

const Globe = dynamic(() => import("@/globe/Globe"), {
  ssr: false,
  loading: () => <div className="globe globe-loading" />,
});

const VIEWS: readonly AtlasView[] = ["all", ...FACETS];
const TONE_COLOR: Record<Exclude<AtlasTone, null>, string> = {
  0: "var(--atlas-learning)",
  1: "var(--atlas-1)",
  2: "var(--atlas-2)",
  3: "var(--atlas-3)",
  4: "var(--atlas-4)",
};

/** The player's globe, painted by what they have mastered in one facet or all four. */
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
    const practice = tone === 4 ? t.atlas.legendMastered : t.atlas.box(cards[cardKey(id, view)]?.box ?? 1);
    return outcome ? `${t.atlas.daily[outcome]} · ${practice}` : practice;
  }

  return (
    <div className="mode-layout">
      <div className="mode-stage">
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
        <ul className="atlas-legend" aria-label={viewName}>
          <li>
            <span className="swatch" style={{ background: "var(--land)" }} aria-hidden="true" />
            {t.atlas.legendUnseen}
          </li>
          <li>
            <span className="swatch" style={{ background: TONE_COLOR[0] }} aria-hidden="true" />
            {t.atlas.legendLearning}
          </li>
          {view === "all" ? (
            ([1, 2, 3, 4] as const).map((n) => (
              <li key={n}>
                <span className="swatch" style={{ background: TONE_COLOR[n] }} aria-hidden="true" />
                {t.atlas.legendFacets(n)}
              </li>
            ))
          ) : (
            <li>
              <span className="swatch" style={{ background: TONE_COLOR[4] }} aria-hidden="true" />
              {t.atlas.legendMastered}
            </li>
          )}
        </ul>
        <p className="globe-hint">{t.globe.hint}</p>
      </div>

      <div className="mode-panel">
        <p className="mode-intro">{t.atlas.intro}</p>

        <div className="atlas-views" role="group" aria-label={t.atlas.viewsLabel}>
          {VIEWS.map((v) => {
            const locked = v !== "all" && !TRAINABLE_FACETS.includes(v);
            const count = v === "all" || locked ? null : facetCount(cards, countryIds, v);
            return (
              <button
                key={v}
                type="button"
                className="atlas-view"
                aria-pressed={view === v}
                disabled={locked}
                onClick={() => setView(v)}
              >
                <span className="atlas-view-name">{v === "all" ? t.atlas.all : t.facets[v]}</span>
                {count && <span className="atlas-view-count">{t.atlas.count(count.mastered, countryIds.length)}</span>}
                {locked && (
                  <span className="atlas-view-count atlas-view-soon">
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
          <p className="empty-note">{t.atlas.empty}</p>
        ) : (
          <p className="atlas-totals">{t.atlas.totals(totals.facetsMastered, totals.played)}</p>
        )}

        <Link href={ROUTES[locale].practice} className={due ? "button-primary atlas-cta" : "button-quiet atlas-cta"}>
          {t.atlas.cta(due)}
        </Link>

        {[
          { title: t.atlas.masteredList, list: mastered },
          { title: t.atlas.learningList, list: learning },
        ].map(
          ({ title, list }) =>
            list.length > 0 && (
              <section key={title} aria-label={`${title} · ${viewName}`}>
                <h2 className="list-title">
                  {title} · {list.length}
                </h2>
                <ul className="atlas-list">
                  {list.map(({ id, tone }) => (
                    <li key={id}>
                      <span className="swatch" style={{ background: TONE_COLOR[tone ?? 0] }} aria-hidden="true" />
                      <span className="guess-name">{getCountry(id).name[locale]}</span>
                      <span className="guess-km">{detail(id, tone)}</span>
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
