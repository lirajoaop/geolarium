import { Atkinson_Hyperlegible_Next, Gabarito } from "next/font/google";

/** Display face: sturdy and round, reads like a game without being a toy. */
export const display = Gabarito({ subsets: ["latin", "latin-ext"], variable: "--font-display" });
/** Body face: built for legibility, which matters in a game about learning names. */
export const body = Atkinson_Hyperlegible_Next({
  subsets: ["latin", "latin-ext"],
  variable: "--font-body",
  // next/font has no metrics for this family yet: the sized fallback is declared in globals.css.
  adjustFontFallback: false,
  fallback: ["Atkinson Fallback", "system-ui", "sans-serif"],
});

export const fontVariables = `${display.variable} ${body.variable}`;
