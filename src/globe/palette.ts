/**
 * The heat scale, in OKLCH so lightness and chroma change evenly: a quiet
 * lilac grey for cold guesses, through amber and orange, to a deep crimson
 * for countries touching the target.
 */
type Stop = { at: number; l: number; c: number; h: number };

export const HEAT_STOPS: readonly Stop[] = [
  { at: 0, l: 0.76, c: 0.035, h: 285 },
  { at: 0.45, l: 0.83, c: 0.13, h: 85 },
  { at: 0.75, l: 0.7, c: 0.18, h: 50 },
  { at: 1, l: 0.5, c: 0.19, h: 18 },
];

function lerpHue(a: number, b: number, t: number): number {
  const d = ((b - a + 540) % 360) - 180;
  return (a + d * t + 360) % 360;
}

export function heatColor(heat: number): string {
  const h = Math.min(1, Math.max(0, heat));
  const i = Math.max(1, HEAT_STOPS.findIndex((s) => s.at >= h));
  const a = HEAT_STOPS[i - 1];
  const b = HEAT_STOPS[i];
  const t = (h - a.at) / (b.at - a.at || 1);
  const l = a.l + (b.l - a.l) * t;
  const c = a.c + (b.c - a.c) * t;
  return `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${lerpHue(a.h, b.h, t).toFixed(1)})`;
}

/** CSS gradient of the scale, for the legend. */
export const HEAT_GRADIENT = `linear-gradient(to right in oklch, ${HEAT_STOPS.map(
  (s) => `oklch(${s.l} ${s.c} ${s.h}) ${s.at * 100}%`,
).join(", ")})`;
