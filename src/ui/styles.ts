/** Class lists shared by several components. */

const BUTTON = "inline-flex min-h-12 cursor-pointer items-center justify-center rounded-full px-6 text-[1rem] font-bold";
export const BUTTON_PRIMARY = `${BUTTON} mb-1 border-0 bg-act text-on-act shadow-lip hover:brightness-110 active:translate-y-[3px] active:shadow-lip-pressed`;
export const BUTTON_QUIET = `${BUTTON} aria-busy:opacity-60 border-[1.5px] border-line-strong bg-transparent text-ink hover:border-ink`;
/** Opens a destructive action: red on hover and while pressed. */
export const BUTTON_DANGER_QUIET = `${BUTTON} border-[1.5px] border-line-strong bg-transparent text-ink hover:border-danger hover:bg-danger hover:text-on-danger active:border-danger active:bg-danger active:text-on-danger`;
/** Confirms a destructive action. */
export const BUTTON_DANGER = `${BUTTON} mb-1 border-0 bg-danger text-on-danger shadow-[0_4px_0_color-mix(in_oklab,var(--danger),black_35%)] hover:brightness-110 active:translate-y-[3px] active:shadow-[0_1px_0_color-mix(in_oklab,var(--danger),black_35%)]`;
/** A text input beside its button. */
export const FIELD =
  "min-h-12 min-w-0 flex-1 appearance-none rounded-full border-[1.5px] border-line-strong bg-panel px-4 text-[1.0625rem] text-ink focus:border-ink min-[22rem]:px-5";
/** A link in the text; the ::after makes it as tall as a finger needs without moving the lines around it. */
export const TEXT_LINK =
  "relative font-semibold text-verdete underline-offset-3 after:absolute after:inset-x-0 after:-inset-y-2.5 after:content-['']";

const CARD_BUTTON = "mt-3 mb-2.5 inline-flex min-h-12 w-fit items-center rounded-full px-6 font-bold max-[22rem]:px-4 max-[22rem]:text-[0.9375rem]";
/** Call to action of the main card of the lobby, which is a link itself. */
export const CARD_CTA = `${CARD_BUTTON} bg-act text-on-act shadow-lip group-hover:brightness-110 group-active:translate-y-[3px] group-active:shadow-lip-pressed`;
/** The same on the cards beside the main one. */
export const CARD_CTA_QUIET = `${CARD_BUTTON} border-[1.5px] border-line-strong group-hover:border-ink`;
/** What a lobby card has to tell; the quiet one when there is nothing to do. */
export const CARD_FACT = "mt-2 font-semibold text-verdete";
export const CARD_FACT_QUIET = "mt-2 font-semibold text-muted";
/** Title of a page and of a group inside a panel. */
export const PAGE_TITLE = "mt-1 mb-3 text-[1.875rem] leading-tight font-semibold";
export const GROUP_TITLE = "text-[0.9375rem] font-semibold text-muted";

/**
 * A frosted panel over the sky, legible at any point of it. It turns solid
 * where the browser cannot blur what is behind it.
 */
export const GLASS =
  "rounded-[1.625rem] border border-glass-edge bg-glass shadow-glass backdrop-blur-xl backdrop-saturate-150 not-supports-[backdrop-filter:blur(1px)]:bg-panel";
/** A card that is a link itself, with a drawing beside its text. */
export const CARD = `${GLASS} group relative h-full overflow-hidden text-ink no-underline transition-transform duration-200 hover:-translate-y-1 motion-reduce:transition-none motion-reduce:hover:translate-y-0`;
export const CARD_TEXT = "relative flex min-w-0 flex-1 flex-col";
export const CARD_TITLE = "font-display text-[1.375rem] leading-[1.1] font-semibold tracking-[-0.02em]";
export const CARD_BLURB = "mt-1 text-muted";
/** Headline of a scene. */
export const HEADLINE = "font-display font-semibold tracking-[-0.035em] text-balance";

/** Track of a progress bar: the outline shows where the bar ends (≥3:1), the plain inside sets off the fill. */
export const METER_TRACK = "overflow-hidden rounded-full border border-line-strong bg-panel";

/** Colour dot of a country in a list or legend; its size comes with it. */
export const SWATCH = "flex-none rounded-full shadow-[inset_0_0_0_1.5px_var(--guess-edge)]";

/** Locale link and theme button in the header: round, with a 44px hit area. */
export const HEADER_ACTION =
  "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent px-2 font-semibold min-[24rem]:px-3 text-ink hover:bg-paper-deep";

/**
 * On a phone on its side, a board with `aside`, or the daily Flag once over, stands its stage beside the field, as on a computer. A page that
 * puts something over the field sets --over-field to its height; both go away while the keyboard is up.
 * The stage stays in view as the column beside it scrolls, as far from the top as the page glides it (KEYBOARD_MARGIN).
 */
export const ASIDE = {
  board: "sideways:grid-cols-[minmax(0,1fr)_minmax(18.75rem,1.1fr)] sideways:items-start",
  /** Nothing of the field stands under the stage, so it takes the height left: under it go only its own lines. From `md` on the header is taller. */
  stage: "sideways:sticky sideways:top-2 sideways:[--globe-cap:max(100dvh-11.5rem,6.5rem)] sideways:md:[--globe-cap:max(100dvh-12.25rem,6.5rem)] sideways:[--below-globe:3.25rem] sideways:[--below-flag:4.75rem] sideways:[--hints:0px]",
  field: "sideways:mt-(--over-field,0px) sideways:in-data-keyboard:mt-0",
  /** What the page puts over the field, inside a `group/aside` around it and the board. */
  above:
    "sideways:absolute sideways:top-0 sideways:right-0 sideways:w-[max(18.75rem,calc((100%-1.25rem)*1.1/2.1))] sideways:group-has-data-keyboard/aside:hidden",
};
