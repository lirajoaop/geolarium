/** The one place that imports the globe: a second import() would be built as a second copy of it. */
export const loadGlobe = () => import("./Globe");

/**
 * Starts downloading the globe and the map it draws first, for screens that
 * open with a globe. Called as the screen's code loads: asked for only when
 * React gets to the globe, they come later on a slow network.
 */
export function preloadGlobe() {
  if (typeof window === "undefined") return;
  // One that fails here is asked for again by the globe.
  loadGlobe().catch(() => {});
  import("@/data/world-coarse.json").catch(() => {});
}
