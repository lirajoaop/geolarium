"use client";

import dynamic from "next/dynamic";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { PEAKS, type PeakId } from "@/engine/peaks";
import { SUMMIT_M, type Band } from "@/engine/prompts";
import type { GlobeDot } from "@/globe/Globe";
import { loadGlobe } from "@/globe/load";
import { GLOBE_LOADING } from "@/globe/styles";
import { countryByNumeric, getCountry, lngLat, needsDot, zoomToFit } from "@/lib/game-data";
import { Balloon } from "@/ui/Balloon";
import { BAND_COLORS, WRONG_COLOR } from "./bands";
import { planClimb, SCALE_RHYTHM } from "./flight";
import type { SceneState } from "./scene";

const Globe = dynamic(loadGlobe, { loading: () => <div className={GLOBE_LOADING} /> });

const MAX_ZOOM = 5;
/** The names that stay on a low scale, far enough apart. */
const LANDMARKS: readonly PeakId[] = ["neblina", "kilimanjaro", "everest"];

/** As a peak is reached its mark spreads a ring, and its name swells. */
const RING: PropertyIndexedKeyframes = { boxShadow: ["0 0 0 0 currentColor", "0 0 0 0.875rem transparent"] };
const SWELL: PropertyIndexedKeyframes = { scale: ["1", "1.2", "1"] };
const PULSE_MS = 700;

const share = (metres: number) => `${(metres / SUMMIT_M) * 100}%`;
/** On the ground the balloon stands on the foot of the scale, clear of the question under it, and at the top its middle is at the summit. */
const place = (metres: number) => ({ bottom: share(metres), translate: `0 ${(metres / SUMMIT_M) * 50}%` });

type Props = {
  state: SceneState;
  sign: (id: PeakId) => { name: string; height: string };
  tipFor: (id: string, band: Band | null) => string;
  /** The balloon is at this peak. */
  onPeak: (id: PeakId) => void;
  onArrive: () => void;
  /** Tells the player why there is no 3D; null while the place of it has other news. */
  note: string | null;
  globe: { label: string; zoomInLabel: string; zoomOutLabel: string };
};

/** The climb for a device that can't draw it in 3D: a balloon beside a scale of the peaks, and the flat-drawn globe of the other modes. */
export function FlatClimb({ state, sign, tipFor, onPeak, onArrive, note, globe }: Props) {
  const { altitude, flight, prompt, guess, look } = state;
  const balloon = useRef<HTMLDivElement>(null);
  const marks = useRef(new Map<PeakId, HTMLDivElement>());
  /** The height before the flight, and until it ends. */
  const [from, setFrom] = useState(altitude);
  /** The height up to which the peaks are passed, which a flight takes from one to the next. */
  const [passed, setPassed] = useState(altitude);
  if (!flight && (from !== altitude || passed !== altitude)) {
    setFrom(altitude);
    setPassed(altitude);
  }

  const arrive = useEffectEvent(onArrive);
  const reach = useEffectEvent(({ id, height }: (typeof PEAKS)[number]) => {
    setPassed(height);
    const [line, label] = marks.current.get(id)?.children ?? [];
    line?.animate(RING, { duration: PULSE_MS, easing: "ease-out" });
    label?.animate(SWELL, { duration: PULSE_MS, easing: "ease-in-out" });
    onPeak(id);
  });
  useEffect(() => {
    if (!flight) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const hidden = !balloon.current?.getClientRects().length;
    if (still || hidden || from === altitude) return arrive();
    const { ms, stops, arrivals } = planClimb(from, altitude, SCALE_RHYTHM);
    const top = stops[stops.length - 1].ms;
    balloon.current!.animate(
      stops.map((stop) => ({ ...place(stop.metres), offset: stop.ms / top, easing: "ease-in-out" })),
      { duration: top },
    );
    // Timers, which also end in a tab in the background or with the scale hidden halfway.
    const timers = arrivals.map(({ i, at }) => window.setTimeout(() => reach(PEAKS[i]), at));
    timers.push(window.setTimeout(arrive, ms));
    return () => timers.forEach(window.clearTimeout);
  }, [flight, from, altitude]);

  const map = useMemo(() => {
    if (!prompt || !guess) return null;
    const colors = new Map(prompt.answers.map((a) => [a.id, BAND_COLORS[a.band]]));
    if (!colors.has(guess)) colors.set(guess, WRONG_COLOR);
    const fills = new Map<string, string>();
    const dots: GlobeDot[] = [];
    for (const [id, color] of colors) {
      const country = getCountry(id);
      fills.set(country.numeric, color);
      if (needsDot(country)) dots.push({ lnglat: lngLat(country), color, numeric: country.numeric });
    }
    return { fills, dots };
  }, [prompt, guess]);
  const focus = useMemo(() => {
    const id = look?.id ?? guess;
    if (!id) return null;
    const country = getCountry(id);
    return { lnglat: lngLat(country), zoom: zoomToFit(country, MAX_ZOOM) };
  }, [look, guess]);

  if (map && prompt) {
    const nameOf = (numeric: string) => {
      const country = countryByNumeric.get(numeric);
      return country ? tipFor(country.id, prompt.answers.find((a) => a.id === country.id)?.band ?? null) : null;
    };
    return (
      <div className="absolute inset-0 grid place-items-center [container-type:size]">
        {/* As large as the shorter side of what is free. */}
        <div className="size-[min(100cqw,100cqh)] *:max-h-full!">
          <Globe {...globe} fills={map.fills} dots={map.dots} focus={focus} nameOf={nameOf} />
        </div>
      </div>
    );
  }
  return (
    // In flight the stage goes down to where the card was: the scale keeps about the size it has over a question.
    <div aria-hidden="true" data-flying={flight ? "" : undefined} className="absolute inset-0 mx-auto max-w-[26rem] pt-16 pb-3 [container-type:size] in-data-keyboard:pt-3 in-data-keyboard:pb-1.5 data-flying:max-h-[55dvh] sideways:data-flying:max-h-none">
      {note && (
        <p className="absolute top-0 left-0 z-10 rounded-full border border-glass-edge bg-panel px-3 py-1 text-[0.8125rem] font-semibold whitespace-nowrap text-muted in-data-keyboard:hidden">{note}</p>
      )}
      <div className="relative ml-6 h-full border-l-4 border-ink/40 [@container(max-height:1.5rem)]:hidden">
        {PEAKS.map(({ id, height }) => (
          <div
            key={id}
            ref={(mark) => {
              marks.current.set(id, mark!);
              return () => void marks.current.delete(id);
            }}
            data-passed={passed >= height || undefined}
            className={`absolute -left-3.5 flex translate-y-1/2 items-center gap-2 text-[0.8125rem] leading-none font-semibold transition-colors duration-300 data-passed:text-verdete [@container(max-width:15rem)]:gap-1.5 [@container(max-width:15rem)]:text-[0.75rem] ${LANDMARKS.includes(id) ? "" : "[@container(max-height:9rem)]:hidden"}`}
            style={{ bottom: share(height) }}
          >
            <span className="h-1 w-6 rounded-full bg-current" />
            <span className="origin-left [@container(max-height:2.5rem)]:hidden">
              {sign(id).name} · {sign(id).height}
            </span>
          </div>
        ))}
        {/* Above the keyboard its size follows the scale's, so it stays in view from the ground to the last question. */}
        <div
          ref={balloon}
          data-balloon
          className="absolute right-[6%] w-16 transition-[bottom,translate] duration-1000 motion-reduce:transition-none md:w-24 [@container(max-height:9rem)]:w-[min(69cqh,2rem)] [@container(max-width:15rem)]:right-0 in-data-keyboard:w-[min(0.75rem+20cqh,4rem)]!"
          style={place(altitude)}
        >
          <Balloon className="block w-full" />
        </div>
      </div>
    </div>
  );
}
