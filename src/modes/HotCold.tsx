"use client";

import dynamic from "next/dynamic";
import { use, useMemo } from "react";
import { browser } from "react-dom";
import { CONTENT, ROUTES } from "@/content";
import { rankGuesses } from "@/engine/hotcold";
import { wrongGuesses } from "@/engine/round";
import { roundScore } from "@/engine/scoring";
import type { Locale } from "@/engine/types";
import { HEAT_GRADIENT, heatColor } from "@/globe/palette";
import { buildShareText, shareUrl, useDailyRound } from "@/lib/daily-round";
import { countryByNumeric, getCountry, km } from "@/lib/game-data";
import { CountryCard } from "@/ui/CountryCard";
import { GuessInput } from "@/ui/GuessInput";
import { ResultPanel } from "@/ui/ResultPanel";
import type { GlobeDot } from "@/globe/Globe";

const Globe = dynamic(() => import("@/globe/Globe"), {
  ssr: false,
  loading: () => <div className="globe globe-loading" />,
});

/** Countries this small are hard to see even when coloured: add a dot. */
const DOT_BELOW_KM2 = 2_500;
const TARGET_COLOR = "var(--verdete)";
/** Area that fills the globe comfortably at zoom 1; smaller answers zoom in. */
const REVEAL_AREA_KM2 = 4_000_000;
const MAX_REVEAL_ZOOM = 5;

export default function HotCold({ locale }: { locale: Locale }) {
  use(browser("The daily round lives in localStorage and depends on today's date."));
  const t = CONTENT[locale];
  const { day, round, guess, surrender } = useDailyRound("hotcold");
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
      if (!country.onMap || country.areaKm2 < DOT_BELOW_KM2) {
        dots.push({ lnglat: [country.latlng[1], country.latlng[0]], color, numeric: country.numeric });
      }
    }
    const last = finished ? round.target : round.guesses.at(-1);
    const focusCountry = last ? getCountry(last) : null;
    return {
      fills,
      dots,
      focus: focusCountry
        ? {
            lnglat: [focusCountry.latlng[1], focusCountry.latlng[0]] as [number, number],
            // At the end, zoom so even a small answer is plain to see.
            zoom: finished
              ? Math.min(MAX_REVEAL_ZOOM, Math.max(1, Math.sqrt(REVEAL_AREA_KM2 / focusCountry.areaKm2)))
              : undefined,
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
              score={roundScore(wrongGuesses(round), 0)}
              shareText={buildShareText(t, "hotcold", day, round, shareUrl(locale, "hotcold", day, round))}
              lobbyHref={ROUTES[locale].lobby}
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
          </>
        )}

        {ranked.length === 0 ? (
          <p className="empty-note">{t.hotcold.empty}</p>
        ) : (
          <section aria-labelledby="guesses-title">
            <h2 id="guesses-title" className="list-title">
              {t.hotcold.closest} · {round.guesses.length}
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

        {!finished && round.guesses.length > 0 && (
          <button type="button" className="button-quiet give-up" onClick={surrender}>
            {t.hotcold.giveUp}
          </button>
        )}
      </div>
    </div>
  );
}
