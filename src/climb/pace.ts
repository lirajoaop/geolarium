/**
 * Keeps the scene smooth: it measures how long the frames take, asks for a
 * lower resolution while that helps and gives the 3D up on a device that
 * draws it in software.
 */

/** Slower than this on average, in ms, and frames are being missed (60 a second take 16.7). */
const SLOW_MS = 19;
/** Slower than this on average, no resolution saves it. */
const HOPELESS_MS = 150;
/** This many frames in a row this slow, even the first ones, and there is no point in waiting for a sample. */
const STUCK_MS = 400;
const STUCK_FRAMES = 4;
/** A longer gap is the page in the background, not a slow frame. */
const GAP_MS = 2000;
/** A sample ends at this many frames or this much time, whichever comes first. */
const SAMPLE_FRAMES = 90;
const SAMPLE_MS = 4000;
/** The first frames carry the work of opening the scene. */
const WARM_UP = 8;
const STEP = 0.85;
const MIN_SCALE = 0.5;
/** A step helps when the frames get this much faster; after a few that don't, the best scale stays. */
const WORTH = 0.95;
const TRIES = 3;

export type Pace = {
  /** Takes the time since the last frame, in ms, and says what to change, if anything. */
  frame: (ms: number) => { scale: number } | "give-up" | null;
};

export function createPace(start: number): Pace {
  let scale = start;
  let warm = 0;
  let stuck = 0;
  let count = 0;
  let total = 0;
  let best = { ms: Infinity, scale: start };
  let tries = 0;
  let settled = false;

  return {
    frame(ms) {
      stuck = ms > STUCK_MS ? stuck + 1 : 0;
      if (stuck >= STUCK_FRAMES) return "give-up";
      if (ms > GAP_MS || settled || ++warm <= WARM_UP) return null;
      count++;
      total += ms;
      if (count < SAMPLE_FRAMES && total < SAMPLE_MS) return null;
      const mean = total / count;
      count = total = 0;
      if (mean > HOPELESS_MS) return "give-up";
      if (mean <= SLOW_MS || scale <= MIN_SCALE) return null;
      if (mean < best.ms * WORTH) {
        best = { ms: mean, scale };
        tries = 0;
      }
      if (++tries > TRIES) {
        settled = true;
        scale = best.scale;
      } else {
        scale *= STEP;
      }
      return { scale };
    },
  };
}
