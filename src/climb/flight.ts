import { PEAKS } from "@/engine/peaks";
import { SUMMIT_M } from "@/engine/prompts";
import { clamp, lerp } from "./matrix";
import { EVEREST } from "./route";

/**
 * The rhythm of a climb: how high the balloon is at each moment, and when it
 * reaches each peak on the way. Times in milliseconds from the start, heights
 * in metres.
 */

export type Rhythm = {
  /** A climb that reaches no peak. */
  climb: number;
  /** What each peak passed adds to it. */
  pass: number;
  /** Of a pass, how long the balloon lingers from the height of the peak on. */
  linger: number;
  /** Metres a second it still climbs meanwhile. */
  crawl: number;
  /** The least a stretch between two stops takes. */
  stretch: number;
  /** At the summit: from the end of the climb to the ground, and the rest there. */
  landing: number;
  rest: number;
  /** No climb takes longer than this. */
  limit: number;
};

/** In 3D: slow beside each peak, and a landing on Everest. */
export const SCENE_RHYTHM: Rhythm = { climb: 4600, pass: 1200, linger: 600, crawl: 40, stretch: 1500, landing: 1400, rest: 1200, limit: 7000 };
/** Beside the drawn scale: a stop at the mark of each peak. */
export const SCALE_RHYTHM: Rhythm = { climb: 1500, pass: 500, linger: 500, crawl: 0, stretch: 400, landing: 0, rest: 500, limit: 2500 };

/** A peak reached, by its place in `PEAKS`: its flag goes up at `at`. */
export type Arrival = { i: number; at: number };
type Stop = { ms: number; metres: number; speed: number };

export type Climbing = {
  /** How long it all takes. */
  ms: number;
  arrivals: readonly Arrival[];
  /** Where the balloon is at the start, as it stops or slows down, as it goes on and at the end of the climb. */
  stops: readonly Stop[];
  heightAt: (ms: number) => number;
  /** From 0, in the air, to 1, standing on the summit. */
  landedAt: (ms: number) => number;
  /** Whether the burner is on: it stops before each stretch ends. */
  burnsAt: (ms: number) => boolean;
};

/** From 0 to 1, still at both ends. */
const smooth = (t: number) => {
  const x = clamp(t);
  return x ** 3 * (x * (6 * x - 15) + 10);
};
/** The same, much faster in the middle. */
const rush = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** The burner stops before the balloon does. */
const BURN_UNTIL = 0.72;
/** The view opens before a peak is reached and closes after; on the summit it stays. */
const VIEW = { opens: 1400, open: 100, closes: 900, closed: 2100 };
const SUMMIT_VIEW = { opens: 2600, open: 900 };
const HOIST_MS = 750;

/** How much the view is given to a peak, from 0 to 1. */
export function viewOf({ i, at }: Arrival, ms: number): number {
  const { opens, open } = i === EVEREST ? SUMMIT_VIEW : VIEW;
  const opened = smooth((ms - at + opens) / (opens - open));
  return i === EVEREST ? opened : opened - smooth((ms - at - VIEW.closes) / (VIEW.closed - VIEW.closes));
}

/** How high the flag of a peak is, from 0 to 1. */
export const flagOf = ({ at }: Arrival, ms: number): number => {
  const t = clamp((ms - at) / HOIST_MS);
  return 1 - (1 - t) ** 3;
};

/** Height between two stops, at their speeds on each end and with no jolt. */
function between(a: Stop, b: Stop, ms: number): number {
  const seconds = (b.ms - a.ms) / 1000;
  const t = (ms - a.ms) / (b.ms - a.ms);
  const leaving = t - 6 * t ** 3 + 8 * t ** 4 - 3 * t ** 5;
  const coming = -4 * t ** 3 + 7 * t ** 4 - 3 * t ** 5;
  return lerp(a.metres, b.metres, smooth(t)) + seconds * (a.speed * leaving + b.speed * coming);
}

/** Plans the climb between two heights. */
export function planClimb(from: number, to: number, rhythm: Rhythm): Climbing {
  const passed = PEAKS.flatMap(({ height }, i) => (from < height && to >= height && i < EVEREST ? { height, i } : []));
  const atSummit = from < SUMMIT_M && to >= SUMMIT_M;
  const after = atSummit ? rhythm.landing + rhythm.rest : 0;
  const top = Math.min(rhythm.climb + passed.length * rhythm.pass, rhythm.limit - after);
  // With many peaks in one climb it lingers less, for the way between them to have at least half the time.
  const linger = Math.min(rhythm.linger, top / 2 / passed.length);

  // The time out of the peaks goes to the stretches between them, the longest ones taking the most.
  const free = top - passed.length * linger;
  const least = Math.min(rhythm.stretch, free / (passed.length + 1));
  const spare = free - least * (passed.length + 1);
  const stops: Stop[] = [{ ms: 0, metres: from, speed: 0 }];
  const arrivals: Arrival[] = [];
  passed.forEach(({ height, i }, k) => {
    const last = stops[stops.length - 1];
    const next = passed[k + 1]?.height ?? to;
    // Close to where it came from or to where it goes, it crawls slower, so it never has to go back.
    const speed = Math.min(rhythm.crawl, (height - last.metres) / 7, (next - height) / 7);
    const at = last.ms + least + (spare * (height - last.metres)) / (to - from);
    arrivals.push({ i, at });
    stops.push({ ms: at, metres: height, speed }, { ms: at + linger, metres: height + (speed * linger) / 1000, speed });
  });
  stops.push({ ms: top, metres: to, speed: 0 });
  if (atSummit) arrivals.push({ i: EVEREST, at: top + rhythm.landing });

  return {
    ms: top + after,
    arrivals,
    stops,
    heightAt(ms) {
      if (ms >= top) return to;
      if (ms <= 0) return from;
      if (!passed.length) return lerp(from, to, rush(ms / top));
      const i = stops.findIndex((stop) => ms < stop.ms);
      return between(stops[i - 1], stops[i], ms);
    },
    burnsAt(ms) {
      const i = stops.findIndex((stop) => ms < stop.ms);
      return i % 2 === 1 && ms - stops[i - 1].ms < (stops[i].ms - stops[i - 1].ms) * BURN_UNTIL;
    },
    // It leaves the way up a little before the end of it, so the two are one move.
    landedAt: (ms) => (atSummit ? smooth((ms - top * 0.8) / (top * 0.2 + rhythm.landing)) : 0),
  };
}
