/** Class lists shared by several components. */

const BUTTON = "inline-flex min-h-12 cursor-pointer items-center justify-center rounded-full px-6 text-[1rem] font-bold";
export const BUTTON_PRIMARY = `${BUTTON} mb-1 border-0 bg-act text-on-act shadow-lip hover:brightness-110 active:translate-y-[3px] active:shadow-lip-pressed`;
export const BUTTON_QUIET = `${BUTTON} border-[1.5px] border-line-strong bg-transparent text-ink hover:border-ink`;
/** A text input beside its button. */
export const FIELD =
  "min-h-12 min-w-0 flex-1 appearance-none rounded-full border-[1.5px] border-line-strong bg-panel px-5 text-[1.0625rem] text-ink focus:border-ink";
export const TEXT_LINK = "font-semibold text-verdete underline-offset-3";

/** Call to action under the name of a lobby card; the quiet one when there is nothing to do. */
export const CARD_CTA = "mt-2 font-bold text-verdete";
export const CARD_CTA_QUIET = "mt-2 font-bold text-muted";

/**
 * A frosted panel over the sky, legible at any point of it. It turns solid
 * where the browser cannot blur what is behind it.
 */
export const GLASS =
  "rounded-[1.625rem] border border-glass-edge bg-glass shadow-glass backdrop-blur-xl backdrop-saturate-150 not-supports-[backdrop-filter:blur(1px)]:bg-panel";
/** Headline of a scene. */
export const HEADLINE = "font-display font-semibold tracking-[-0.035em] text-balance";

/** Colour dot of a country in a list or legend; its size comes with it. */
export const SWATCH = "flex-none rounded-full shadow-[inset_0_0_0_1.5px_var(--guess-edge)]";

/** Locale link and theme button in the header: round, with a 44px hit area. */
export const HEADER_ACTION =
  "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent px-2 font-semibold min-[24rem]:px-3 text-ink hover:bg-paper-deep";
