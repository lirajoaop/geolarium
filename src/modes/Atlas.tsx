"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { use, useEffect, useMemo, useRef, useState } from "react";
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
import { choiceOptions, pickFindTarget } from "@/engine/atlas-play";
import { heat } from "@/engine/distance";
import { MASTERED_BOX } from "@/engine/leitner";
import { TRAINABLE_FACETS, trainingQueue } from "@/engine/training";
import { FACETS, type Facet, type Locale } from "@/engine/types";
import type { GlobeDot } from "@/globe/Globe";
import { heatColor } from "@/globe/palette";
import { useToday } from "@/lib/daily-round";
import { countries, countryByNumeric, countryIds, getCountry, km, lngLat, needsDot, zoomToFit } from "@/lib/game-data";
import { useProgress } from "@/lib/store";
import { GLOBE_LOADING } from "@/globe/styles";
import { BUTTON_PRIMARY, BUTTON_QUIET, SWATCH } from "@/ui/styles";
import { answerInAtlas, ChoicePanel, FindPanel, type AtlasPlay } from "./AtlasPlay";

const Globe = dynamic(() => import("@/globe/Globe"), {
  ssr: false,
  loading: () => <div className={GLOBE_LOADING} />,
});

const VIEWS: readonly AtlasView[] = ["all", ...FACETS];
const LEGEND_SWATCH = `${SWATCH} size-3.5`;
const VIEW_COUNT = "text-[0.8125rem] tabular-nums opacity-85";
const TONES = [1, 2, 3, 4, 5] as const;
const TARGET_COLOR = "var(--verdete)";
/** Enough zoom to show a small country found on the globe, with its neighbours. */
const FIND_ZOOM = 3;
/** Countries just asked to find stay out of the draw for this many questions. */
const FIND_RECENT = 30;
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
  const [play, setPlay] = useState<AtlasPlay | null>(null);
  const [recentFinds, setRecentFinds] = useState<string[]>([]);
  const panelRef = useRef<HTMLDivElement>(null);
  const globeRef = useRef<HTMLDivElement>(null);
  const cards = useMemo(() => progress?.cards ?? {}, [progress]);
  const finding = play?.kind === "find" ? play : null;
  /** Bumped each time a question opens, to bring it into view. */
  const [opened, setOpened] = useState<{ kind: AtlasPlay["kind"]; n: number } | null>(null);

  // A new question comes into view: the panel for a tapped country, the globe for one to find.
  useEffect(() => {
    if (!opened) return;
    const target = opened.kind === "find" ? globeRef.current : panelRef.current;
    const rect = target?.getBoundingClientRect();
    if (target && rect && (rect.top < 0 || rect.bottom > window.innerHeight)) {
      target.scrollIntoView({ behavior: "smooth", block: opened.kind === "find" ? "start" : "nearest" });
    }
  }, [opened]);

  function open(next: AtlasPlay) {
    setPlay(next);
    setOpened((o) => ({ kind: next.kind, n: (o?.n ?? 0) + 1 }));
  }

  function openCountry(countryId: string) {
    open({ kind: "choice", countryId, facet: null, options: [], picked: null, answer: null });
  }

  function changeChoice(next: AtlasPlay) {
    const fresh = next.kind === "choice" && next.facet && next.answer === null && next.options.length === 0;
    const facetChanged = next.kind === "choice" && play?.kind === "choice" && next.facet !== play.facet;
    if (next.kind === "choice" && next.facet && (fresh || facetChanged)) {
      setPlay({ ...next, options: choiceOptions(countries, getCountry(next.countryId), next.facet, Math.random) });
    } else {
      setPlay(next);
    }
  }

  function startFind() {
    const countryId = pickFindTarget(countryIds, cards, today, recentFinds, Math.random);
    setRecentFinds((r) => [...r, countryId].slice(-FIND_RECENT));
    open({ kind: "find", countryId, picked: null, answer: null });
  }

  function answerFind(picked: string | null) {
    if (!finding || finding.answer || !progress) return;
    const answer = answerInAtlas(progress, finding.countryId, "location", picked === finding.countryId, today);
    setPlay({ ...finding, picked, answer });
  }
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

  /** The globe while finding: blank, with every tiny country tappable; then the answer and the tap. */
  const findGlobe = useMemo(() => {
    if (!finding) return null;
    const fills = new Map<string, string>();
    const colors = new Map<string, string>();
    if (finding.answer) {
      colors.set(finding.countryId, TARGET_COLOR);
      if (finding.picked && finding.picked !== finding.countryId) {
        const d = km(finding.picked, finding.countryId);
        colors.set(finding.picked, heatColor(d === 0 ? 1 : heat(d)));
      }
    }
    for (const [id, color] of colors) fills.set(getCountry(id).numeric, color);
    const dots: GlobeDot[] = countries
      .filter(needsDot)
      .map((c) => ({ lnglat: lngLat(c), color: colors.get(c.id) ?? "var(--land)", numeric: c.numeric }));
    const target = getCountry(finding.countryId);
    const focus = finding.answer ? { lnglat: lngLat(target), zoom: zoomToFit(target, FIND_ZOOM) } : null;
    return { fills, dots, focus };
  }, [finding]);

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
      <div className="split:sticky split:top-4" ref={globeRef}>
        <Globe
          fills={findGlobe?.fills ?? fills}
          dots={findGlobe?.dots ?? dots}
          focus={findGlobe?.focus ?? null}
          label={finding ? t.atlasPlay.globeFind : t.atlas.globeLabel(viewName, mastered.length)}
          onPick={(numeric) => {
            const country = countryByNumeric.get(numeric);
            if (!country) return;
            if (!finding) openCountry(country.id);
            else if (!finding.answer) answerFind(country.id);
          }}
          nameOf={(numeric) => {
            const country = countryByNumeric.get(numeric);
            if (!country) return null;
            // While finding, naming countries would give the answer away.
            if (finding) return finding.answer ? country.name[locale] : null;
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
        {play && progress && (
          <div ref={panelRef} className="mb-4 scroll-mt-4">
            {play.kind === "choice" ? (
              <ChoicePanel
                play={play}
                progress={progress}
                today={today}
                locale={locale}
                t={t}
                onChange={changeChoice}
                onClose={() => setPlay(null)}
              />
            ) : (
              <FindPanel
                play={play}
                progress={progress}
                today={today}
                locale={locale}
                t={t}
                onDontKnow={() => answerFind(null)}
                onNext={startFind}
                onClose={() => setPlay(null)}
              />
            )}
          </div>
        )}

        <p className="mb-3 text-muted">
          {t.atlas.intro} {t.atlasPlay.tapHint}
        </p>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-1.5" role="group" aria-label={t.atlas.viewsLabel}>
          {VIEWS.map((v) => {
            const count = v === "all" ? null : facetCount(cards, countryIds, v);
            return (
              <button
                key={v}
                type="button"
                className="flex min-h-12 cursor-pointer flex-col items-start gap-0.5 rounded-xl border-[1.5px] border-line-strong bg-panel px-3 py-2 text-left text-ink hover:border-ink aria-pressed:border-verdete aria-pressed:bg-verdete aria-pressed:text-on-verdete"
                aria-pressed={view === v}
                onClick={() => setView(v)}
              >
                <span className="font-bold">{v === "all" ? t.atlas.all : t.facets[v]}</span>
                {count && <span className={VIEW_COUNT}>{t.atlas.count(count.mastered, countryIds.length)}</span>}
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
        <button type="button" className={`${BUTTON_QUIET} mt-2 mb-1 w-full`} onClick={startFind}>
          {t.atlasPlay.find}
        </button>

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
                    <li key={id}>
                      <button
                        type="button"
                        className="flex w-full cursor-pointer items-center gap-3 rounded-xl border-0 bg-panel px-3 py-2 text-left text-ink hover:bg-paper-deep"
                        onClick={() => openCountry(id)}
                      >
                        <span className={`${SWATCH} size-5`} style={{ background: TONE_COLOR[tone] }} aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold">{getCountry(id).name[locale]}</span>
                          {view !== "all" && (
                            <span className="block text-[0.8125rem] text-muted">{detail(id, tone)}</span>
                          )}
                        </span>
                        <FacetRings boxes={countryBoxes(cards, id)} view={view} label={t.atlas.ringsLabel(boxesSummary(id))} />
                      </button>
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
