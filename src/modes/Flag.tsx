"use client";

import { use } from "react";
import { browser } from "react-dom";
import { CONTENT, reviewWhen, ROUTES } from "@/content";
import { heat } from "@/engine/distance";
import { FLAG_COLUMNS, FLAG_TILES, revealOrder, visibleTiles } from "@/engine/flag";
import { bearing, compassPoint } from "@/engine/geo";
import { inOvertime, wrongGuesses } from "@/engine/round";
import { roundScore } from "@/engine/scoring";
import type { Locale } from "@/engine/types";
import { heatColor } from "@/globe/palette";
import { buildShareText, shareUrl, useDailyRound } from "@/lib/daily-round";
import { flagSrc, getCountry, km } from "@/lib/game-data";
import { CountryCard } from "@/ui/CountryCard";
import { GuessInput } from "@/ui/GuessInput";
import { GuessRow } from "@/ui/GuessRow";
import { OvertimePanel } from "@/ui/OvertimePanel";
import { ResultPanel } from "@/ui/ResultPanel";

/** A tile of the flag veil, hatched like the paper it hides under. */
const TILE =
  "border border-paper bg-tile bg-[repeating-linear-gradient(45deg,transparent_0_10px,var(--tile-mark)_10px_12px)] transition-opacity duration-[450ms] ease-[ease]";

const ARROWS = { N: "↑", NE: "↗", E: "→", SE: "↘", S: "↓", SW: "↙", W: "←", NW: "↖" } as const;

export default function Flag({ locale }: { locale: Locale }) {
  use(browser("The daily round lives in localStorage and depends on today's date."));
  const t = CONTENT[locale];
  const { day, round, limit, card, guess, surrender, hint } = useDailyRound("flag");
  const overtime = inOvertime(round, limit);
  const finished = round.status !== "playing";
  const target = getCountry(round.target);
  const visible = visibleTiles(revealOrder(day), round);
  const nf = new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en");

  return (
    <div className="grid gap-5 split:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] split:items-start">
      <div className="split:sticky split:top-4">
        <figure className="relative mx-auto aspect-[4/3] max-w-[30rem] overflow-hidden rounded-xl border-2 border-ink">
          {/* eslint-disable-next-line @next/next/no-img-element -- static SVG flags */}
          <img
            src={flagSrc(target)}
            alt={finished ? t.flag.altFull(target.name[locale]) : t.flag.alt}
            className="block size-full object-cover select-none"
            draggable={false}
          />
          <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${FLAG_COLUMNS}, 1fr)` }} aria-hidden="true">
            {Array.from({ length: FLAG_TILES }, (_, i) => (
              <span key={i} className={`${TILE} ${visible.has(i) ? "opacity-0" : ""}`} />
            ))}
          </div>
        </figure>
        {!finished && !overtime && (
          <p className="mt-3 text-center font-bold">{t.flag.left(limit - round.guesses.length)}</p>
        )}
      </div>

      <div>
        {finished ? (
          <>
            <ResultPanel
              round={round}
              limit={limit}
              score={roundScore(wrongGuesses(round), round.hints)}
              shareText={buildShareText(t, "flag", day, round, shareUrl(locale, "flag", day, round))}
              lobbyHref={ROUTES[locale].lobby}
              practice={card && card.due > day ? { when: reviewWhen(t, card.due - day), href: ROUTES[locale].practice } : undefined}
              t={t.result}
            />
            <CountryCard country={target} locale={locale} t={t} />
          </>
        ) : (
          <>
            <p className="mb-3 text-muted">{t.flag.intro}</p>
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

        {round.guesses.length === 0 ? (
          <p className="mt-4 text-muted">{t.flag.empty}</p>
        ) : (
          <ol className="grid gap-1.5">
            {round.guesses.map((id) => {
              const country = getCountry(id);
              if (id === round.target) {
                return <GuessRow key={id} isTarget color="var(--verdete)" name={country.name[locale]} detail="✓" />;
              }
              const d = km(id, round.target);
              const point = compassPoint(bearing(country.latlng, target.latlng));
              return (
                <GuessRow
                  key={id}
                  color={heatColor(d === 0 ? 1 : heat(d))}
                  name={country.name[locale]}
                  detail={
                    d === 0 ? (
                      t.hotcold.neighbour
                    ) : (
                      <>
                        <span className="sr-only">{t.flag.direction(nf.format(d), t.compass[point])}</span>
                        <span aria-hidden="true">
                          {nf.format(d)} km {ARROWS[point]}
                        </span>
                      </>
                    )
                  }
                />
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}
