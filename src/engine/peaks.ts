import { SUMMIT_M } from "./prompts";

/** The peaks the balloon passes on its way up, at their real heights in metres. */
export const PEAKS = [
  { id: "neblina", height: 2995 },
  { id: "fuji", height: 3776 },
  { id: "montBlanc", height: 4806 },
  { id: "kilimanjaro", height: 5895 },
  { id: "aconcagua", height: 6961 },
  { id: "everest", height: SUMMIT_M },
] as const;

export type PeakId = (typeof PEAKS)[number]["id"];

/** The highest peak at or below a height, or null while under all of them. */
export function highestPeak(metres: number): (typeof PEAKS)[number] | null {
  return PEAKS.findLast((peak) => metres >= peak.height) ?? null;
}
