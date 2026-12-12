"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { use, useMemo, useState } from "react";
import { browser } from "react-dom";
import { CONTENT, ROUTES } from "@/content";
import {
  atlasScore,
  atlasTone,
  atlasTotals,
  countryBoxes,
  dailyOutcome,
  facetCount,
  MAX_TONE,
  type AtlasBox,
  type AtlasTone,
  type AtlasView,
} from "@/engine/atlas";
import { MASTERED_BOX } from "@/engine/leitner";
import { TRAINABLE_FACETS, trainingQueue } from "@/engine/training";
import { FACETS, type Facet, type Locale } from "@/engine/types";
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
const TONES = [1, 2, 3, 4, 5] as const;
const TONE_COLOR: Record<Exclude<AtlasTone, null>, string> = {
  1: "var(--atlas-learning)",
  2: "var(--atlas-1)",
  3: "var(--atlas-2)",
  4: "var(--atlas-3)",
  5: "var(--atlas-4)",
};

/** The tone of a single facet in a given box. */
const boxTone = (box: Exclude<AtlasBox, 0>): Exclude<AtlasTone, null> => (box === MASTERED_BOX ? MAX_TONE : box);

/** Glyphs drawn inside each facet's ring, centred on 12,12. */
const FACET_GLYPH: Record<Facet, string> = {
  flag: "M8.75 17V7M8.75 7.5h6.75v4.75H8.75Z",
  location: "M12 16.5s-3-3.2-3-5.25a3 3 0 0 1 6 0c0 2.05-3 5.25-3 5.25Z",
  capital: "M12 7.5l1.3 2.7 2.9.4-2.1 2 .5 2.9-2.6-1.4-2.6 1.4.5-2.9-2.1-2 2.9-.4Z",
};

const RING_R = 10;
const RING_LENGTH = 2 * Math.PI * RING_R;

/** One ring per facet: filled by how far its box is towards mastery. */
function FacetRings({ boxes, view, label }: { boxes: Record<Facet, AtlasBox>; view: AtlasView; label: string }) {
  return (
    <span className="flex flex-none gap-1" role="img" aria-label={label}>
      {FACETS.map((facet) => {
        const box = boxes[facet];
        const dimmed = view !== "all" && view !== facet;
        return (
          <svg key={facet} viewBox="0 0 24 24" className={`size-6 ${dimmed ? "opacity-35" : ""}`} aria-hidden="true">
            <circle cx="12" cy="12" r={RING_R} fill="none" stroke="var(--tile)" strokeWidth="3" />
            {box > 0 && (
              <circle
                cx="12"
                cy="12"
                r={RING_R}
                fill="none"
                stroke={TONE_COLOR[boxTone(box as Exclude<AtlasBox, 0>)]}
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={`${(RING_LENGTH * box) / MASTERED_BOX} ${RING_LENGTH}`}
                transform="rotate(-90 12 12)"
              />
            )}
            <path
              d={FACET_GLYPH[facet]}
              fill="currentColor"
              stroke="currentColor"
              strokeWidth={facet === "flag" ? 1.4 : 0}
              strokeLinejoin="round"
              className={box ? "text-ink" : "text-muted"}
            />
          </svg>
        );
      })}
    </span>
  );
}

/** The player's globe, painted by the Leitner box of one facet or the sum of all of them. */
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
    type Row = { id: string; tone: Exclude<AtlasTone, null>; score: number };
    const mastered: Row[] = [];
    const learning: Row[] = [];
    for (const country of countries) {
      const tone = atlasTone(cards, country.id, view);
      if (tone === null) continue;
      const color = TONE_COLOR[tone];
      fills.set(country.numeric, color);
      if (needsDot(country)) dots.push({ lnglat: lngLat(country), color, numeric: country.numeric });
      (tone === MAX_TONE ? mastered : learning).push({ id: country.id, tone, score: atlasScore(cards, country.id) });
    }
    const name = (id: string) => getCountry(id).name[locale];
    const byName = (a: Row, b: Row) => name(a.id).localeCompare(name(b.id), locale);
    const byProgress = (a: Row, b: Row) => b.tone - a.tone || b.score - a.score || byName(a, b);
    return { fills, dots, mastered: mastered.sort(byName), learning: learning.sort(byProgress) };
  }, [cards, view, locale]);

  const totals = atlasTotals(cards, countryIds);
  const due = trainingQueue(cards, today, TRAINABLE_FACETS).length;

  /** Each played facet's box, e.g. "bandeira 2/4 · capital 1/4". */
  function boxesSummary(id: string): string {
    const boxes = countryBoxes(cards, id);
    return FACETS.filter((f) => boxes[f] > 0)
      .map((f) => t.atlas.boxOf(t.facets[f].toLowerCase(), boxes[f]))
      .join(" · ");
  }

  /**
   * What follows a country's name: every facet's box, or, in a single facet,
   * how the daily went and where practice has taken it.
   */
  function detail(id: string, tone: Exclude<AtlasTone, null>): string {
    if (view === "all") return boxesSummary(id);
    const outcome = progress ? dailyOutcome(progress.daily, id, view) : null;
    const practice = tone === MAX_TONE ? t.atlas.legendMastered : t.atlas.box(tone);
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
          {view === "all" ? (
            <li>
              {t.atlas.legendStart}{" "}
              <span className="inline-flex gap-0.5" aria-hidden="true">
                {TONES.map((tone) => (
                  <span key={tone} className={LEGEND_SWATCH} style={{ background: TONE_COLOR[tone] }} />
                ))}
              </span>{" "}
              {t.atlas.legendAll}
            </li>
          ) : (
            ([1, 2, 3, 4] as const).map((box) => (
              <li key={box}>
                <span className={LEGEND_SWATCH} style={{ background: TONE_COLOR[boxTone(box)] }} aria-hidden="true" />
                {box === MASTERED_BOX ? t.atlas.legendMastered : t.atlas.box(box)}
              </li>
            ))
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
                      <span className={`${SWATCH} size-5`} style={{ background: TONE_COLOR[tone] }} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{getCountry(id).name[locale]}</span>
                        {view !== "all" && (
                          <span className="block text-[0.8125rem] text-muted">{detail(id, tone)}</span>
                        )}
                      </span>
                      <FacetRings boxes={countryBoxes(cards, id)} view={view} label={t.atlas.ringsLabel(boxesSummary(id))} />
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
