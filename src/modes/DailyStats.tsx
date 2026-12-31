"use client";

import { CONTENT, type Content, type PlayableMode } from "@/content";
import { ALL_BANDS } from "@/climb/bands";
import { climbedDays, pathStats, type PathDays } from "@/engine/path-days";
import { runUpTo } from "@/engine/progress";
import { dailyStats, type DailyStats as Stats } from "@/engine/stats";
import type { Locale } from "@/engine/types";
import { heightText } from "@/lib/metres";
import { usePathDays } from "@/lib/path-store";
import { useProgress } from "@/lib/store";
import { useToday } from "@/lib/today";
import { PhoneFold } from "@/ui/PhoneFold";
import { GLASS } from "@/ui/styles";

const MODES: PlayableMode[] = ["hotcold", "flag"];

function Figure({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="text-center">
      <dd className="font-display text-[1.5rem] leading-none font-semibold tabular-nums">{value}</dd>
      <dt className="mt-1 text-[0.8125rem] text-muted">{label}</dt>
    </div>
  );
}

/** One horizontal bar, as long as its count relative to the tallest. */
function Row({ label, count, max, fill, name }: { label: string; count: number; max: number; fill: string; name: string }) {
  return (
    <li className="col-span-full grid grid-cols-subgrid items-center text-[0.8125rem]" aria-label={name}>
      <span className="text-right text-muted tabular-nums" aria-hidden>
        {label}
      </span>
      <span className="flex items-center gap-1.5" aria-hidden>
        <span className={`block h-4 rounded-sm ${fill}`} style={{ width: `${max ? (count / max) * 100 : 0}%`, minWidth: count ? "0.5rem" : 0 }} />
        <span className="tabular-nums">{count}</span>
      </span>
    </li>
  );
}

function ModeStats({ mode, stats, t }: { mode: PlayableMode; stats: Stats; t: Content }) {
  const s = t.stats;
  const max = Math.max(...stats.distribution, stats.overtime, stats.gaveUp);
  const name = t.modes[mode].name;
  return (
    <section className={`${GLASS} p-5`} aria-label={name}>
      <h3 className="mb-3 font-bold">{name}</h3>
      <dl className="grid grid-cols-4 gap-2">
        <Figure value={stats.played} label={s.played} />
        <Figure value={s.rate(stats.winRate)} label={s.winRate} />
        <Figure value={stats.currentStreak} label={s.current} />
        <Figure value={stats.bestStreak} label={s.best} />
      </dl>
      {stats.played === 0 ? (
        <p className="mt-3 text-[0.875rem] text-muted">{s.empty}</p>
      ) : (
        <PhoneFold more={s.showDistribution} less={s.hideDistribution} about={name}>
          <p className="mt-1 mb-1.5 text-[0.875rem] font-semibold md:mt-4">{s.distribution}</p>
          <ol className="grid grid-cols-[max-content_1fr] gap-x-2 gap-y-1" aria-label={s.distributionLabel(name)}>
            {stats.distribution.map((count, i) => (
              <Row key={i} label={String(i + 1)} count={count} max={max} fill="bg-fill" name={s.guessBar(i + 1, count)} />
            ))}
            <Row label={s.overtime} count={stats.overtime} max={max} fill="bg-line-strong" name={`${s.overtime}: ${stats.overtime}`} />
            <Row label={s.gaveUp} count={stats.gaveUp} max={max} fill="bg-line-strong" name={`${s.gaveUp}: ${stats.gaveUp}`} />
          </ol>
          <p className="mt-2 text-[0.8125rem] text-muted">{s.average(stats.averageGuesses)}</p>
        </PhoneFold>
      )}
    </section>
  );
}

function ClimbStats({ climbs, today, locale }: { climbs: PathDays; today: number; locale: Locale }) {
  const { path, stats: t } = CONTENT[locale];
  const stats = pathStats(climbs);
  const max = Math.max(...Object.values(stats.bands), stats.missed);
  const height = (m: number | null) => (m === null ? "–" : heightText(m, locale));
  return (
    <section className={`${GLASS} p-5 sm:col-span-2`} aria-label={path.name}>
      <h3 className="mb-3 font-bold">{path.name}</h3>
      <dl className="grid grid-cols-2 gap-x-2 gap-y-4 sm:grid-cols-4">
        <Figure value={stats.played} label={t.played} />
        <Figure value={runUpTo(climbedDays(climbs), today)} label={t.current} />
        <Figure value={height(stats.averageHeight)} label={t.averageHeight} />
        <Figure value={height(stats.bestHeight)} label={t.bestHeight} />
      </dl>
      {stats.played === 0 ? (
        <p className="mt-3 text-[0.875rem] text-muted">{t.empty}</p>
      ) : (
        <PhoneFold more={t.showDistribution} less={t.hideDistribution} about={path.name}>
          <p className="mt-1 mb-1.5 text-[0.875rem] font-semibold md:mt-4">{t.rarity}</p>
          <ol className="grid grid-cols-[max-content_1fr] gap-x-2 gap-y-1" aria-label={t.rarityLabel(path.name)}>
            {ALL_BANDS.map((band) => (
              <Row key={band} label={path.bands[band - 1]} count={stats.bands[band]} max={max} fill="bg-fill" name={`${path.bands[band - 1]}: ${stats.bands[band]}`} />
            ))}
            <Row label={t.missed} count={stats.missed} max={max} fill="bg-line-strong" name={`${t.missed}: ${stats.missed}`} />
          </ol>
        </PhoneFold>
      )}
    </section>
  );
}

/** What each daily mode has summed up so far. */
export default function DailyStats({ locale, titleClass }: { locale: Locale; titleClass: string }) {
  const t = CONTENT[locale];
  const today = useToday();
  const progress = useProgress();
  const climbs = usePathDays();
  if (!progress || !climbs) return null;
  return (
    <>
      <h2 className={titleClass}>{t.stats.title}</h2>
      <p className="mb-3 text-[0.875rem] text-muted">{t.stats.hint}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {MODES.map((mode) => (
          <ModeStats key={mode} mode={mode} stats={dailyStats(progress, mode, today)} t={t} />
        ))}
        <ClimbStats climbs={climbs} today={today} locale={locale} />
      </div>
    </>
  );
}
