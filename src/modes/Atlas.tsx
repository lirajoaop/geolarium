"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { use, useEffect, useMemo, useRef, useState } from "react";
import { browser, flushSync } from "react-dom";
import { CONTENT, regionName, ROUTES, type Content } from "@/content";
import {
  atlasScore,
  atlasTone,
  atlasTotals,
  countryBoxes,
  dailyOutcome,
  facetCount,
  MAX_TONE,
  paintTone,
  type AtlasBox,
  type AtlasTone,
  type AtlasView,
} from "@/engine/atlas";
import { flagOptions, pickFindTarget } from "@/engine/atlas-play";
import { discoveryByRegion, newlyDiscovered, sharePercent, type Share } from "@/engine/discovery";
import { heat } from "@/engine/distance";
import { MASTERED_BOX } from "@/engine/leitner";
import { TRAINABLE_FACETS, trainingQueue } from "@/engine/training";
import { FACETS, type Facet, type Locale } from "@/engine/types";
import type { GlobeDot } from "@/globe/Globe";
import { loadGlobe, preloadGlobe } from "@/globe/load";
import { heatColor } from "@/globe/palette";
import { spoilers } from "@/lib/spoilers";
import { km } from "@/lib/distances";
import { countries, countryByNumeric, countryIds, getCountry, lngLat, needsDot, zoomToFit } from "@/lib/game-data";
import { loadRevealed, saveRevealed } from "@/lib/revealed";
import { useStanding } from "@/lib/standing";
import { useProgress } from "@/lib/store";
import { useToday } from "@/lib/today";
import { GLOBE_LOADING } from "@/globe/styles";
import { BUTTON_PRIMARY, BUTTON_QUIET, GLASS, GROUP_TITLE, METER_TRACK, SWATCH } from "@/ui/styles";
import { UnlockNotice } from "@/ui/UnlockNotice";
import { answerInAtlas, FindPanel, FlagPanel, type AtlasPlay } from "./AtlasPlay";
import { StandingSummary } from "./Profile";

preloadGlobe();
const Globe = dynamic(loadGlobe, {
  ssr: false,
  loading: () => <div className={GLOBE_LOADING} />,
});

const VIEWS: readonly AtlasView[] = ["all", ...FACETS];
/** Two actions side by side, whose text may take two lines on a phone. */
const ACTION = "mb-1 px-2! text-center leading-tight max-split:text-[0.9375rem]";
const LEGEND_SWATCH = `${SWATCH} size-3.5`;
/** Blank paper with a dashed edge, as the globe draws undiscovered countries. */
const BLANK_SWATCH = "size-3.5 flex-none rounded-full border border-dashed border-(--blank-edge) bg-(--blank)";
const VIEW_COUNT = "text-[0.8125rem] tabular-nums opacity-85";
const TONES = [1, 2, 3, 4, 5] as const;
/** Countries a list shows before "Show all". */
const LIST_PREVIEW = 10;
const TARGET_COLOR = "var(--orb-known)";
const SHARE_TEXT = "text-[0.8125rem] tabular-nums text-muted";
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
};

const RING_R = 9.5;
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
            {/* The same arc twice: a dark edge, so its length shows whatever its colour. */}
            {box > 0 &&
              [
                { stroke: "var(--guess-edge)", width: 4.75 },
                { stroke: TONE_COLOR[boxTone(box as Exclude<AtlasBox, 0>)], width: 3 },
              ].map(({ stroke, width }) => (
                <circle
                  key={width}
                  cx="12"
                  cy="12"
                  r={RING_R}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={width}
                  strokeLinecap="round"
                  strokeDasharray={`${(RING_LENGTH * box) / MASTERED_BOX} ${RING_LENGTH}`}
                  transform="rotate(-90 12 12)"
                />
              ))}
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

/** A thin bar filled by the share of countries discovered. */
function ShareBar({ share }: { share: Share }) {
  return (
    <span className={`mt-1 block h-2 ${METER_TRACK}`} aria-hidden="true">
      <span
        className="block h-full rounded-full bg-fill"
        style={{ width: `${share.total ? (share.found / share.total) * 100 : 0}%` }}
      />
    </span>
  );
}

/** How much of the world is discovered: per continent, each opening on its subregions. */
function Discovery({ discovered, locale, t }: { discovered: ReadonlySet<string>; locale: Locale; t: Content }) {
  const { world, regions } = useMemo(() => discoveryByRegion(countries, discovered), [discovered]);
  const name = (key: string) => regionName(locale, key);
  const byName = (a: string, b: string) => name(a).localeCompare(name(b), locale);
  const share = (s: Share) => t.discovery.share(s.found, s.total, sharePercent(s));
  return (
    <section className={`${GLASS} p-4 md:p-5`} aria-label={t.discovery.title}>
      <h2 className={`${GROUP_TITLE} mb-1`}>
        {t.discovery.title} · {t.discovery.world(sharePercent(world))}
      </h2>
      <p className="mb-2 text-[0.8125rem] text-muted">{t.discovery.hint}</p>
      <ul className="grid gap-1">
        {[...regions]
          .sort((a, b) => byName(a.region, b.region))
          .map((region) => (
            <li key={region.region}>
              <details className="group rounded-2xl bg-panel/70">
                <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-2xl px-3 py-2 hover:bg-paper-deep [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold">{name(region.region)}</span>
                      <span className={SHARE_TEXT}>{share(region)}</span>
                    </span>
                    <ShareBar share={region} />
                  </span>
                  <svg
                    viewBox="0 0 24 24"
                    className="size-4 flex-none text-muted transition-transform group-open:rotate-180 motion-reduce:transition-none"
                    aria-hidden="true"
                  >
                    <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </summary>
                <ul className="grid gap-2.5 px-3 pt-1 pb-3" aria-label={t.discovery.subregions(name(region.region))}>
                  {[...region.subregions]
                    .sort((a, b) => byName(a.subregion, b.subregion))
                    .map((sub) => (
                      <li key={sub.subregion} className="text-[0.875rem]">
                        <span className="flex items-baseline justify-between gap-2">
                          <span>{name(sub.subregion)}</span>
                          <span className={SHARE_TEXT}>{share(sub)}</span>
                        </span>
                        <ShareBar share={sub} />
                      </li>
                    ))}
                </ul>
              </details>
            </li>
          ))}
      </ul>
    </section>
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
  const [expandedLists, setExpandedLists] = useState<ReadonlySet<string>>(new Set());
  const panelRef = useRef<HTMLElement>(null);
  const globeRef = useRef<HTMLDivElement>(null);
  const findRef = useRef<HTMLButtonElement>(null);
  const cards = useMemo(() => progress?.cards ?? {}, [progress]);
  const finding = play?.kind === "find" ? play : null;
  /** Bumped each time a question opens, to bring it into view. */
  const [opened, setOpened] = useState<{ kind: AtlasPlay["kind"]; n: number } | null>(null);

  const order = useStanding()?.discovered ?? null;
  const discovered = useMemo(() => new Set(order ?? []), [order]);
  const discoveredNumerics = useMemo(() => new Set([...discovered].map((id) => getCountry(id).numeric)), [discovered]);
  /** What the globe has shown coloured in, and the countries colouring in now. */
  const [shown, setShown] = useState<{ order: readonly string[] | null; unveil: readonly string[] }>({
    order: null,
    unveil: [],
  });
  // New discoveries are unveiled once the globe shows the blank map again (finding hides it). On the
  // first visit nothing has been revealed yet, so every discovered country unveils.
  if (order && !finding && shown.order !== order) {
    const before = shown.order ? new Set(shown.order) : (loadRevealed() ?? new Set<string>());
    setShown({ order, unveil: newlyDiscovered(order, before) });
  }
  useEffect(() => {
    if (shown.order) saveRevealed(shown.order);
  }, [shown.order]);
  const unveil = useMemo(() => shown.unveil.map((id) => getCountry(id).numeric), [shown.unveil]);
  /** Turn to the latest country unveiled, so it colours in within view. */
  const unveilFocus = useMemo(() => {
    const last = shown.unveil.at(-1);
    return last ? { lnglat: lngLat(getCountry(last)) } : null;
  }, [shown.unveil]);

  const answered = Boolean(play?.answer);
  /** The last step brought into view: Next.js runs effects again when it shows a page it kept. */
  const shownStep = useRef("");
  useEffect(() => {
    const panel = panelRef.current;
    const step = opened ? `${opened.n}:${answered}` : "";
    if (!opened || !panel || step === shownStep.current) return;
    shownStep.current = step;
    const view = (element: HTMLElement | null) => element?.scrollIntoView({ block: "nearest" });
    // The last one matters most when they do not all fit: the globe to find a country, the way on after an answer.
    view(panel);
    if (answered) {
      const next = panel.querySelector<HTMLButtonElement>("[data-next]");
      next?.focus({ preventScroll: true });
      view(next);
    } else {
      panel.focus({ preventScroll: true });
      if (opened.kind === "find") view(globeRef.current);
    }
  }, [opened, answered]);

  function open(next: AtlasPlay) {
    setPlay(next);
    // A question takes the globe's focus: an unveiling already played never turns it back.
    setShown((s) => (s.unveil.length ? { ...s, unveil: [] } : s));
    setOpened((o) => ({ kind: next.kind, n: (o?.n ?? 0) + 1 }));
  }

  /** The actions come back in place of the question, and the focus with them. */
  function close() {
    flushSync(() => setPlay(null));
    findRef.current?.focus({ preventScroll: true });
  }

  function openCountry(countryId: string) {
    const options = flagOptions(countries, getCountry(countryId), Math.random);
    open({ kind: "flag", countryId, options, picked: null, answer: null });
  }

  function startFind() {
    const countryId = pickFindTarget(countryIds, cards, today, spoilers(today), recentFinds, Math.random);
    setRecentFinds((r) => [...r, countryId].slice(-FIND_RECENT));
    open({ kind: "find", countryId, picked: null, answer: null });
  }

  function toggleList(key: string) {
    setExpandedLists((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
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
      const paint = paintTone(cards, discovered, country.id, view);
      const color = paint && TONE_COLOR[paint];
      if (color) fills.set(country.numeric, color);
      // Every tiny country gets a dot to tap.
      if (needsDot(country)) {
        dots.push({ lnglat: lngLat(country), color: color ?? "var(--land)", numeric: country.numeric, ring: true });
      }
      if (tone === null) continue;
      (tone === MAX_TONE ? mastered : learning).push({ id: country.id, tone, score: atlasScore(cards, country.id) });
    }
    const name = (id: string) => getCountry(id).name[locale];
    const byName = (a: Row, b: Row) => name(a.id).localeCompare(name(b.id), locale);
    const byProgress = (a: Row, b: Row) => b.tone - a.tone || b.score - a.score || byName(a, b);
    return { fills, dots, mastered: mastered.sort(byName), learning: learning.sort(byProgress) };
  }, [cards, view, locale, discovered]);

  /**
   * The globe while finding: blank, with every tiny country tappable but unmarked so the
   * markers give nothing away; then the answer and the tap.
   */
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
      .map((c) => {
        const color = colors.get(c.id);
        return { lnglat: lngLat(c), color: color ?? "var(--land)", numeric: c.numeric, hidden: !color };
      });
    const target = getCountry(finding.countryId);
    const focus = finding.answer ? { lnglat: lngLat(target), zoom: zoomToFit(target, FIND_ZOOM) } : null;
    return { fills, dots, focus };
  }, [finding]);

  const totals = atlasTotals(cards, countryIds);
  const due = trainingQueue(cards, today, TRAINABLE_FACETS).length;

  /** Each played facet's box, e.g. "bandeira 2/4 · localização 1/4". */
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
    <div className="grid grid-cols-1 gap-5 wide:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] wide:grid-rows-[auto_1fr] wide:items-start">
      {/* On a phone the globe, the actions or the question, and the legend follow each other: the wrapper gives way to the grid. */}
      <div className="max-wide:contents wide:sticky wide:top-4 wide:row-span-2">
        <div ref={globeRef} className="scroll-mt-2">
          <Globe
            fills={findGlobe?.fills ?? fills}
            dots={findGlobe?.dots ?? dots}
            discovered={finding ? undefined : discoveredNumerics}
            unveil={unveil}
            focus={findGlobe ? findGlobe.focus : unveilFocus}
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
              if (tone !== null) return t.atlas.tapped(name, detail(country.id, tone));
              if (!discovered.has(country.id)) return t.atlas.tapped(name, t.atlas.blank);
              // Discovered with no card in any category: only a climb does that.
              return atlasScore(cards, country.id) ? name : t.atlas.tapped(name, t.atlas.climbed);
            }}
            zoomInLabel={t.globe.zoomIn}
            zoomOutLabel={t.globe.zoomOut}
          />
        </div>
        {/* While finding, the globe is blank: there is nothing to explain. */}
        {!finding && (
          <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-[0.8125rem] text-muted *:inline-flex *:items-center *:gap-1.5 max-wide:order-2 wide:mt-3" aria-label={viewName}>
            <li>
              <span className={BLANK_SWATCH} aria-hidden="true" />
              {t.atlas.legendBlank}
            </li>
            <li>
              <svg viewBox="0 0 20 20" className="size-4" aria-hidden="true">
                <circle cx="10" cy="10" r="7.5" fill="none" stroke="var(--line-strong)" strokeWidth="1.5" strokeDasharray="2.5 2.5" />
                <circle cx="10" cy="10" r="1.75" fill="var(--ink)" />
              </svg>
              {t.atlas.legendSmall}
            </li>
            {/* Every discovered country has a colour in "all": bare land only shows in a single category. */}
            {view !== "all" && (
              <li>
                <span className={LEGEND_SWATCH} style={{ background: "var(--land)" }} aria-hidden="true" />
                {t.atlas.legendUnseen}
              </li>
            )}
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
        )}
        <p className="mt-2 text-center text-[0.8125rem] text-muted max-wide:order-2 pointer-coarse:hidden">{t.globe.hint}</p>
      </div>

      {/* Right under the globe on a phone: what to play, or the question in its place. */}
      <div className="grid min-w-0 grid-cols-1 gap-4 max-wide:order-1">
        {play && progress ? (
          play.kind === "flag" ? (
            <FlagPanel
              ref={panelRef}
              play={play}
              progress={progress}
              today={today}
              locale={locale}
              t={t}
              onChange={setPlay}
              onClose={close}
            />
          ) : (
            <FindPanel
              ref={panelRef}
              play={play}
              progress={progress}
              today={today}
              locale={locale}
              t={t}
              onDontKnow={() => answerFind(null)}
              onNext={startFind}
              onClose={close}
            />
          )
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Link href={ROUTES[locale].practice} className={`${due ? BUTTON_PRIMARY : BUTTON_QUIET} ${ACTION}`}>
              {t.atlas.cta(due)}
            </Link>
            <button ref={findRef} type="button" className={`${BUTTON_QUIET} ${ACTION}`} onClick={startFind}>
              {t.atlasPlay.find}
            </button>
          </div>
        )}
        {(!play || play.answer) && <UnlockNotice locale={locale} />}
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-4 max-wide:order-3">
        <div className={`${GLASS} p-4 md:p-5`}>
          <p className="mb-3 text-muted max-split:hidden">
            {t.atlas.intro} {t.atlasPlay.tapHint}
          </p>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-1.5" role="group" aria-label={t.atlas.viewsLabel}>
            {VIEWS.map((v) => {
              const count = v === "all" ? null : facetCount(cards, countryIds, v);
              return (
                <button
                  key={v}
                  type="button"
                  className="flex min-h-12 cursor-pointer flex-col items-start gap-0.5 rounded-2xl border-[1.5px] border-line-strong bg-panel/70 px-3.5 py-2 text-left text-ink hover:border-ink aria-pressed:border-act aria-pressed:bg-act aria-pressed:text-on-act"
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                >
                  <span className="font-semibold">{v === "all" ? t.atlas.all : t.facets[v]}</span>
                  {count && <span className={VIEW_COUNT}>{t.atlas.count(count.mastered, countryIds.length)}</span>}
                </button>
              );
            })}
          </div>

          {totals.played > 0 ? (
            <p className="mt-4 font-semibold">{t.atlas.totals(totals.facetsMastered, totals.played)}</p>
          ) : (
            <p className="mt-4 text-muted">{discovered.size ? t.atlas.onlyClimbed : t.atlas.empty}</p>
          )}
        </div>

        <StandingSummary locale={locale} />

        <Discovery discovered={discovered} locale={locale} t={t} />

        {[
          { key: "mastered", title: t.atlas.masteredList, list: mastered },
          { key: "learning", title: t.atlas.learningList, list: learning },
        ].map(({ key, title, list }) => {
          if (list.length === 0) return null;
          const expandable = list.length > LIST_PREVIEW;
          const expanded = expandedLists.has(key);
          const visible = expandable && !expanded ? list.slice(0, LIST_PREVIEW) : list;
          const listId = `atlas-list-${key}`;
          return (
            <section key={key} className={`${GLASS} p-4 md:p-5`} aria-label={`${title} · ${viewName}`}>
              <h2 className={`${GROUP_TITLE} mb-2`}>
                {title} · {list.length}
              </h2>
              <ul id={listId} className="grid gap-1">
                {visible.map(({ id, tone }) => (
                  <li key={id}>
                    <button
                      type="button"
                      className="flex w-full cursor-pointer items-center gap-3 rounded-2xl border-0 bg-panel/70 px-3 py-2 text-left text-ink hover:bg-paper-deep"
                      onClick={() => openCountry(id)}
                    >
                      <span className={`${SWATCH} size-5`} style={{ background: TONE_COLOR[tone] }} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{getCountry(id).name[locale]}</span>
                        {view !== "all" && <span className="block text-[0.8125rem] text-muted">{detail(id, tone)}</span>}
                      </span>
                      <FacetRings boxes={countryBoxes(cards, id)} view={view} label={t.atlas.ringsLabel(boxesSummary(id))} />
                    </button>
                  </li>
                ))}
              </ul>
              {expandable && (
                <button
                  type="button"
                  className={`${BUTTON_QUIET} mt-2 w-full`}
                  aria-expanded={expanded}
                  aria-controls={listId}
                  onClick={() => toggleList(key)}
                >
                  {expanded ? t.atlas.showLess(LIST_PREVIEW) : t.atlas.showAll(list.length)}
                </button>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
