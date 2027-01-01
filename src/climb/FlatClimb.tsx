"use client";

import dynamic from "next/dynamic";
import { useEffect, useEffectEvent, useMemo } from "react";
import { PEAKS, type PeakId } from "@/engine/peaks";
import { SUMMIT_M, type Band } from "@/engine/prompts";
import type { GlobeDot } from "@/globe/Globe";
import { loadGlobe } from "@/globe/load";
import { GLOBE_LOADING } from "@/globe/styles";
import { countryByNumeric, getCountry, lngLat, needsDot, zoomToFit } from "@/lib/game-data";
import { Balloon } from "@/ui/Balloon";
import { BAND_COLORS, WRONG_COLOR } from "./bands";
import type { SceneState } from "./scene";

const Globe = dynamic(loadGlobe, { loading: () => <div className={GLOBE_LOADING} /> });

const MAX_ZOOM = 5;

type Props = {
  state: SceneState;
  sign: (id: PeakId) => { name: string; height: string };
  tipFor: (id: string, band: Band | null) => string;
  onArrive: () => void;
  globe: { label: string; zoomInLabel: string; zoomOutLabel: string };
};

/** The climb for a device that can't draw it in 3D: a balloon beside a scale of the peaks, and the flat-drawn globe of the other modes. */
export function FlatClimb({ state, sign, tipFor, onArrive, globe }: Props) {
  const arrive = useEffectEvent(onArrive);
  useEffect(() => {
    if (state.flight) arrive();
  }, [state.flight]);

  const { prompt, guess, look } = state;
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
  const share = (metres: number) => `${(metres / SUMMIT_M) * 100}%`;
  return (
    <div aria-hidden="true" className="absolute inset-0 mx-auto max-w-[26rem] pt-16 pb-3 [container-type:size]">
      {/* The names would run over each other in the room the keyboard leaves. */}
      <div className="relative ml-6 h-full border-l-4 border-ink/40 [@container(max-height:9rem)]:hidden">
        {PEAKS.map(({ id, height }) => (
          <div
            key={id}
            data-passed={state.altitude >= height || undefined}
            className="absolute -left-3.5 flex translate-y-1/2 items-center gap-2 text-[0.8125rem] leading-none font-semibold data-passed:text-verdete"
            style={{ bottom: share(height) }}
          >
            <span className="h-1 w-6 rounded-full bg-current" />
            {sign(id).name} · {sign(id).height}
          </div>
        ))}
        {/* On the ground it stands on the foot of the scale, clear of the question under it, and at the top its middle is at the summit. */}
        <div
          data-balloon
          className="absolute right-[6%] w-16 transition-[bottom,translate] duration-1000 motion-reduce:transition-none md:w-24"
          style={{ bottom: share(state.altitude), translate: `0 ${(state.altitude / SUMMIT_M) * 50}%` }}
        >
          <Balloon className="block w-full" />
        </div>
      </div>
    </div>
  );
}
