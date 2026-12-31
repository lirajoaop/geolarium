import type { Band } from "@/engine/prompts";

/** Colour of a right answer by how rare it is: greens that deepen, then gold for the rarest. */
export const BAND_COLORS: Record<Band, string> = { 1: "#b4f0c0", 2: "#5fd79b", 3: "#12a066", 4: "#06573c", 5: "#ffb81f" };
export const WRONG_COLOR = "#e8482f";
export const ALL_BANDS = [1, 2, 3, 4, 5] as const satisfies readonly Band[];
