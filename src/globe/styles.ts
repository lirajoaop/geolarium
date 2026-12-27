/**
 * Class lists of the globe, kept apart from Globe.tsx so the pages can draw
 * its placeholder without loading the globe itself.
 */

/** On a touch screen, a page with more above the globe can lower its height with --globe-cap; the hints on a phone (--hints) take up to a third of it. */
export const GLOBE = "relative mx-auto aspect-square max-h-[70dvh] w-full pointer-coarse:max-h-[max(var(--globe-cap,48dvh)*0.66,var(--globe-cap,48dvh)-var(--hints,0px))]";

/** The plain globe while it loads: an ocean disc. */
export const GLOBE_LOADING = `${GLOBE} max-w-[70dvh] rounded-full bg-[radial-gradient(circle_at_32%_30%,var(--ocean),var(--ocean-deep))]`;

/**
 * Hot/Cold's horizon view. With the phone keyboard up (data-keyboard on the
 * board), the globe shrinks so the legend and the field fit in what is left of
 * the screen: --below-globe is the height of what comes between it and the keyboard, besides the hints.
 * max-h-none needs "!" to beat the touch-screen cap, which comes later in the CSS.
 */
export const HORIZON_GLOBE =
  "isolate max-split:transition-[width] max-split:duration-320 max-split:ease-[cubic-bezier(0.2,0,0,1)] max-split:in-data-keyboard:max-h-none! max-split:in-data-keyboard:w-[min(100%,max(4.75rem,calc(var(--keyboard-visible)-var(--below-globe)-var(--hints,0px))))]";

/**
 * The sky behind the horizon view: stars in the ::before (seen only in the dark
 * theme), and a warm glow from below in the ::after as the guesses close in
 * (--warmth, 0 to 1, set by the globe from the balloon's height).
 */
export const SKY =
  "absolute inset-0 -z-1 isolate [container-type:size] overflow-hidden rounded-[1.625rem] border border-glass-edge bg-[linear-gradient(var(--sky-top),var(--sky-bottom)_70%)] shadow-glass " +
  "before:absolute before:inset-0 before:-z-1 before:content-[''] before:bg-[radial-gradient(1.4px_1.4px_at_12%_18%,var(--star),transparent),radial-gradient(1px_1px_at_33%_9%,var(--star),transparent),radial-gradient(1.6px_1.6px_at_71%_22%,var(--star),transparent),radial-gradient(1px_1px_at_86%_12%,var(--star),transparent),radial-gradient(1.2px_1.2px_at_52%_30%,var(--star),transparent),radial-gradient(1px_1px_at_22%_38%,var(--star),transparent),radial-gradient(1.2px_1.2px_at_93%_34%,var(--star),transparent),radial-gradient(1px_1px_at_6%_30%,var(--star),transparent)] " +
  "after:absolute after:inset-0 after:-z-1 after:content-[''] after:bg-[radial-gradient(120%_70%_at_50%_100%,oklch(0.83_0.13_70/0.55),transparent_70%)] after:opacity-[var(--warmth,0)] after:[transition:opacity_1.2s]";

/** A cloud drifting across the sky; its width, height, speed and resting place come per cloud. */
export const CLOUD =
  "absolute left-0 h-[7%] min-h-4 animate-cloud-drift rounded-full bg-(--cloud) blur-[1px] motion-reduce:animate-none! motion-reduce:[translate:var(--rest)] " +
  "before:absolute before:bottom-[20%] before:left-[18%] before:h-[180%] before:w-[55%] before:rounded-[50%] before:bg-inherit before:content-['']";

export const CANVAS = "block size-full cursor-grab touch-none active:cursor-grabbing";

export const ZOOM_BUTTON =
  "size-11 cursor-pointer rounded-full border border-glass-edge bg-panel/85 text-[1.375rem] font-semibold text-ink shadow-glass hover:bg-panel";

/** Name of the tapped country, over the point that was tapped. */
export const LABEL =
  "pointer-events-none absolute -translate-x-1/2 -translate-y-[calc(100%+10px)] rounded-full bg-ink px-3 py-1.5 text-[0.9375rem] font-bold whitespace-nowrap text-paper shadow-[0_4px_14px_rgb(14_26_25/0.25)]";

/** Leaves, frost and sparks thrown by the balloon, appended as <i> by the globe. */
export const FX = "pointer-events-none absolute inset-0 overflow-visible *:absolute *:-mt-[5px] *:-ml-[5px] *:size-2.5 *:rounded-[0_100%]";

/**
 * Hot/Cold balloon: it flies to each guess, floats lower as guesses warm and
 * lands on the answer. The globe positions, sizes and shows it every frame, so
 * nothing here transitions the transform. The globe also sets the mood classes
 * (is-flying, is-shivering, is-landed, is-roaring) that pick the animations below.
 */
/** Clips the balloon to the sky, so a point dragged towards the edge does not carry it out of the frame. */
export const BALLOON_FRAME = "pointer-events-none absolute inset-0 overflow-hidden rounded-[1.625rem]";
export const BALLOON =
  "pointer-events-none absolute top-0 left-0 size-0 opacity-0 drop-shadow-[0_6px_8px_rgb(14_26_25/0.25)] will-change-[transform,opacity]";
export const BALLOON_BOB =
  "size-full origin-bottom animate-balloon-bob in-[.is-flying]:animate-balloon-sway in-[.is-shivering]:animate-balloon-shiver in-[.is-landed]:animate-balloon-land motion-reduce:animate-none!";
export const BALLOON_FLAME =
  "origin-[50px_116px] animate-balloon-flicker [transition:fill_0.6s] in-[.is-roaring]:animate-balloon-roar motion-reduce:animate-none!";
export const BALLOON_SCARF = "origin-[47px_118px] animate-balloon-wave motion-reduce:animate-none!";
