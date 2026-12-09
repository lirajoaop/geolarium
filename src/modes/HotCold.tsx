"use client";

import dynamic from "next/dynamic";
import { use, useMemo } from "react";
import { browser } from "react-dom";
import { CONTENT, reviewWhen, ROUTES } from "@/content";
import { rankGuesses } from "@/engine/hotcold";
import { inOvertime, wrongGuesses } from "@/engine/round";
import { roundScore } from "@/engine/scoring";
import type { Locale } from "@/engine/types";
import { HEAT_GRADIENT, heatColor } from "@/globe/palette";
import { buildShareText, shareUrl, useDailyRound } from "@/lib/daily-round";
import { countryByNumeric, getCountry, km, lngLat, needsDot, zoomToFit } from "@/lib/game-data";
import { CountryCard } from "@/ui/CountryCard";
import { GuessInput } from "@/ui/GuessInput";
import { OvertimePanel } from "@/ui/OvertimePanel";
import { ResultPanel } from "@/ui/ResultPanel";
import type { GlobeDot } from "@/globe/Globe";

const Globe = dynamic(() => import("@/globe/Globe"), {
  ssr: false,
  loading: () => <div className="globe globe-loading" />,
});

const TARGET_COLOR = "var(--verdete)";
const MAX_REVEAL_ZOOM = 5;

export default function HotCold({ locale }: { locale: Locale }) {
  use(browser("The daily round lives in localStorage and depends on today's date."));
  const t = CONTENT[locale];
  const { day, round, limit, card, guess, surrender, hint } = useDailyRound("hotcold");
  const overtime = inOvertime(round, limit);
  const used = round.guesses.length;
  const finished = round.status !== "playing";
  const ranked = rankGuesses(round.guesses, round.target, km);
  const nf = new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en");

  const { fills, dots, focus } = useMemo(() => {
    const fills = new Map<string, string>();
    const dots: GlobeDot[] = [];
    const shown = finished && !round.guesses.includes(round.target) ? [...round.guesses, round.target] : round.guesses;
    for (const id of shown) {
      const country = getCountry(id);
      const color = id === round.target ? TARGET_COLOR : heatColor(rankGuesses([id], round.target, km)[0].heat);
      fills.set(country.numeric, color);
      if (needsDot(country)) dots.push({ lnglat: lngLat(country), color, numeric: country.numeric });
    }
    const last = finished ? round.target : round.guesses.at(-1);
    const focusCountry = last ? getCountry(last) : null;
    return {
      fills,
      dots,
      focus: focusCountry
        ? {
            lnglat: lngLat(focusCountry),
            // At the end, zoom so even a small answer is plain to see.
            zoom: finished ? zoomToFit(focusCountry, MAX_REVEAL_ZOOM) : undefined,
          }
        : null,
    };
  }, [round, finished]);

  const target = getCountry(round.target);

  return (
    <div className="mode-layout">
      <div className="mode-stage">
        <Globe
          fills={fills}
          dots={dots}
          focus={focus}
          label={t.hotcold.globeLabel(round.guesses.length)}
          nameOf={(numeric) => countryByNumeric.get(numeric)?.name[locale] ?? null}
          zoomInLabel={t.globe.zoomIn}
          zoomOutLabel={t.globe.zoomOut}
        />
        <div className="heat-legend" aria-hidden="true">
          <span>{t.hotcold.legendCold}</span>
          <span className="heat-bar" style={{ background: HEAT_GRADIENT }} />
          <span>{t.hotcold.legendHot}</span>
        </div>
        <p className="globe-hint">{t.globe.hint}</p>
      </div>

      <div className="mode-panel">
        {finished ? (
          <>
            <ResultPanel
              round={round}
              limit={limit}
              score={roundScore(wrongGuesses(round), round.hints)}
              shareText={buildShareText(t, "hotcold", day, round, shareUrl(locale, "hotcold", day, round))}
              lobbyHref={ROUTES[locale].lobby}
              practice={card && card.due > day ? { when: reviewWhen(t, card.due - day), href: ROUTES[locale].practice } : undefined}
              t={t.result}
            />
            <CountryCard country={target} locale={locale} t={t} />
          </>
        ) : (
          <>
            <p className="mode-intro">{t.hotcold.intro}</p>
            <GuessInput
              locale={locale}
              t={t.guess}
              onGuess={(country) => (guess(country.id) === "repeated" ? t.guess.repeated : null)}
            />
            {overtime && (
              <OvertimePanel
                round={round}
                limit={limit}
                target={target}
                locale={locale}
                t={t.overtime}
                giveUpLabel={t.hotcold.giveUp}
                onHint={hint}
                onGiveUp={surrender}
              />
            )}
          </>
        )}

        {ranked.length === 0 ? (
          <p className="empty-note">{t.hotcold.empty}</p>
        ) : (
          <section aria-labelledby="guesses-title">
            <h2 id="guesses-title" className="list-title">
              {t.hotcold.closest} ·{" "}
              {used <= limit ? t.overtime.used(used, limit) : `${t.overtime.used(limit, limit)} +${used - limit}`}
            </h2>
            <ol className="guess-results">
              {ranked.map((g) => {
                const isTarget = g.id === round.target;
                return (
                  <li key={g.id} className={isTarget ? "is-target" : undefined}>
                    <span
                      className="swatch"
                      style={{ background: isTarget ? TARGET_COLOR : heatColor(g.heat) }}
                      aria-hidden="true"
                    />
                    <span className="guess-name">{getCountry(g.id).name[locale]}</span>
                    <span className="guess-km">
                      {isTarget ? "✓" : g.km === 0 ? t.hotcold.neighbour : t.hotcold.km(nf.format(g.km))}
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {!finished && !overtime && used > 0 && (
          <button type="button" className="button-quiet mt-4 w-full" onClick={surrender}>
            {t.hotcold.giveUp}
          </button>
        )}
      </div>
    </div>
  );
}
