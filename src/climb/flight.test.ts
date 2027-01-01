import { describe, expect, it } from "vitest";
import { PEAKS } from "@/engine/peaks";
import { altitude, BANDS, PROMPTS_PER_ROUND, SUMMIT_M, type Band } from "@/engine/prompts";
import { flagOf, planClimb, SCALE_RHYTHM, SCENE_RHYTHM, viewOf, type Rhythm } from "./flight";
import { EVEREST } from "./route";

/** The height after answers worth this many bands in all. */
const heightOf = (bands: number) => altitude(Array.from({ length: bands }, () => ({ band: 1 as Band })));
/** Every climb the game can ask for: from any height, with any right answer. */
const CLIMBS = Array.from({ length: BANDS * PROMPTS_PER_ROUND }, (_, from) => from).flatMap((from) =>
  Array.from({ length: BANDS }, (_, i) => from + i + 1)
    .filter((to) => to <= BANDS * PROMPTS_PER_ROUND)
    .map((to) => [heightOf(from), heightOf(to)] as const),
);
const peaksIn = (from: number, to: number) => PEAKS.filter(({ height }) => from < height && to >= height);
const climbsPast = (n: number) => CLIMBS.filter(([from, to]) => to < SUMMIT_M && peaksIn(from, to).length === n);

describe("the climb in 3D", () => {
  const plan = (from: number, to: number) => planClimb(from, to, SCENE_RHYTHM);

  it("takes as long as it always did when it reaches no peak", () => {
    const climbs = climbsPast(0);
    expect(climbs.length).toBeGreaterThan(20);
    for (const [from, to] of climbs) {
      const climb = plan(from, to);
      expect(climb).toMatchObject({ ms: 4600, arrivals: [] });
      expect(climb.heightAt(2300)).toBeCloseTo((from + to) / 2);
      expect(climb.landedAt(climb.ms)).toBe(0);
    }
  });

  it("takes a little longer for each peak it passes, and never over seven seconds", () => {
    expect(new Set(climbsPast(1).map(([from, to]) => plan(from, to).ms))).toEqual(new Set([5800]));
    expect(new Set(climbsPast(2).map(([from, to]) => plan(from, to).ms))).toEqual(new Set([7000]));
    expect(climbsPast(3)).toEqual([]);
    for (const [from, to] of CLIMBS) expect(plan(from, to).ms).toBeLessThanOrEqual(7000);
  });

  it("is at the height of each peak when its flag goes up, and slow beside it", () => {
    for (const [from, to] of CLIMBS.filter(([, to]) => to < SUMMIT_M)) {
      const climb = plan(from, to);
      expect(climb.arrivals.map(({ i }) => PEAKS[i].id)).toEqual(peaksIn(from, to).map(({ id }) => id));
      for (const { at, i } of climb.arrivals) {
        expect(climb.heightAt(at)).toBeCloseTo(PEAKS[i].height, 6);
        expect(climb.heightAt(at + 600) - climb.heightAt(at - 200)).toBeLessThan(60);
      }
    }
  });

  it("gives the news of each peak the time to be read before the next one", () => {
    for (const [from, to] of climbsPast(2)) {
      const [first, second] = plan(from, to).arrivals;
      expect(second.at - first.at).toBeGreaterThan(2300);
    }
  });

  it("gives the view to each peak as its flag goes up, and takes it back before the end", () => {
    for (const [from, to] of CLIMBS) {
      const { arrivals, ms } = plan(from, to);
      for (const arrival of arrivals) {
        expect(viewOf(arrival, 0)).toBe(0);
        expect(viewOf(arrival, arrival.at)).toBe(1);
        expect(flagOf(arrival, arrival.at)).toBe(0);
        expect(viewOf(arrival, arrival.at + 800)).toBe(1);
        expect(flagOf(arrival, arrival.at + 800)).toBe(1);
        // On the summit it stays, until the whole mountain is shown.
        expect(viewOf(arrival, ms)).toBe(arrival.i === EVEREST ? 1 : 0);
      }
    }
  });

  it("is over for who comes back to the page long after", () => {
    for (const [from, to] of CLIMBS) {
      const { arrivals, heightAt, landedAt } = plan(from, to);
      expect(heightAt(Infinity)).toBe(to);
      expect(landedAt(Infinity)).toBe(to === SUMMIT_M ? 1 : 0);
      for (const arrival of arrivals) expect(flagOf(arrival, Infinity)).toBe(1);
    }
  });

  it("lands on the summit once the height is all there, and rests before the end", () => {
    for (const [from, to] of CLIMBS.filter(([, to]) => to === SUMMIT_M)) {
      const climb = plan(from, to);
      const { i, at } = climb.arrivals[climb.arrivals.length - 1];
      expect(i).toBe(EVEREST);
      expect(climb.heightAt(at - 1000)).toBe(SUMMIT_M);
      expect(climb.landedAt(0)).toBe(0);
      expect(climb.landedAt(at - 1000)).toBeLessThan(0.9);
      expect(climb.landedAt(at)).toBe(1);
      expect(climb.ms - at).toBeGreaterThanOrEqual(1000);
    }
  });

  it("passes a peak and lands on the same climb, were there one so long", () => {
    const climb = plan(6000, SUMMIT_M);
    expect(climb.arrivals.map(({ i }) => PEAKS[i].id)).toEqual(["aconcagua", "everest"]);
    expect(climb.ms).toBeLessThanOrEqual(7000);
    expect(climb.heightAt(climb.arrivals[0].at)).toBeCloseTo(6961);
    expect(climb.heightAt(climb.ms)).toBe(SUMMIT_M);
  });
});

describe("the climb beside the drawn scale", () => {
  const plan = (from: number, to: number) => planClimb(from, to, SCALE_RHYTHM);

  it("stops at each peak, and takes no more than two seconds and a half", () => {
    expect(new Set(climbsPast(0).map(([from, to]) => plan(from, to).ms))).toEqual(new Set([1500]));
    expect(new Set(climbsPast(1).map(([from, to]) => plan(from, to).ms))).toEqual(new Set([2000]));
    expect(new Set(climbsPast(2).map(([from, to]) => plan(from, to).ms))).toEqual(new Set([2500]));
    for (const [from, to] of CLIMBS) {
      const { arrivals, stops } = plan(from, to);
      for (const { at, i } of arrivals) expect(stops).toContainEqual({ ms: at, metres: PEAKS[i].height, speed: 0 });
    }
  });

  it("reaches the summit before the end, for its mark to be seen", () => {
    expect(plan(heightOf(20), SUMMIT_M)).toMatchObject({ ms: 2000, arrivals: [{ i: EVEREST, at: 1500 }] });
  });
});

describe.each<[string, Rhythm]>([["in 3D", SCENE_RHYTHM], ["beside the scale", SCALE_RHYTHM]])("every climb %s", (_, rhythm) => {
  it("only goes up, from the height it had to the exact one it earned", () => {
    for (const [from, to] of CLIMBS) {
      const climb = planClimb(from, to, rhythm);
      expect(climb.heightAt(0)).toBe(from);
      expect(climb.heightAt(climb.ms)).toBe(to);
      expect(climb.heightAt(climb.ms * 3)).toBe(to);
      let last = from;
      for (let ms = 0; ms <= climb.ms; ms += 10) {
        const here = climb.heightAt(ms);
        expect(here).toBeGreaterThanOrEqual(last - 1e-9);
        expect(here).toBeLessThanOrEqual(to);
        last = here;
      }
    }
  });

  it("stops at every peak in order, were the whole way up one climb", () => {
    const climb = planClimb(0, SUMMIT_M, rhythm);
    expect(climb.arrivals.map(({ i }) => i)).toEqual(PEAKS.map((_, i) => i));
    expect(climb.ms).toBeLessThanOrEqual(rhythm.limit);
    for (const [i, { ms, metres }] of climb.stops.slice(1).entries()) {
      expect(ms).toBeGreaterThan(climb.stops[i].ms);
      expect(metres).toBeGreaterThanOrEqual(climb.stops[i].metres);
    }
  });

  it("changes speed with no jolt", () => {
    for (const [from, to] of CLIMBS) {
      const climb = planClimb(from, to, rhythm);
      // Over a thousandth of a second, so that a jump stands out from any change that takes its time.
      const speedAt = (ms: number) => climb.heightAt(ms + 0.5) - climb.heightAt(ms - 0.5);
      const speeds = Array.from({ length: climb.ms - 1 }, (_, i) => speedAt(i + 1));
      const jolt = Math.max(speeds[0], ...speeds.slice(1).map((speed, i) => Math.abs(speed - speeds[i])));
      expect(jolt).toBeLessThan(Math.max(...speeds) / 100);
    }
  });
});
