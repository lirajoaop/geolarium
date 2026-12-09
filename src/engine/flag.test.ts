import { describe, expect, it } from "vitest";
import { FLAG_TILES, revealOrder, visibleTiles } from "./flag";
import type { Round } from "./round";

const round = (guesses: string[], status: Round["status"] = "playing"): Round => ({
  target: "BRA",
  guesses,
  status,
  hints: 0,
});

describe("revealOrder", () => {
  it("is a permutation of the tiles, fixed per day", () => {
    expect([...revealOrder(10)].sort()).toEqual(Array.from({ length: FLAG_TILES }, (_, i) => i));
    expect(revealOrder(10)).toEqual(revealOrder(10));
  });

  it("changes from day to day", () => {
    const week = Array.from({ length: 7 }, (_, d) => revealOrder(d).join());
    expect(new Set(week).size).toBeGreaterThan(1);
  });
});

describe("visibleTiles", () => {
  const order = revealOrder(3);

  it("starts with one tile and uncovers one per guess, in order", () => {
    expect(visibleTiles(order, round([]))).toEqual(new Set([order[0]]));
    expect(visibleTiles(order, round(["ARG", "PER"]))).toEqual(new Set(order.slice(0, 3)));
  });

  it("shows the whole flag when the round ends", () => {
    expect(visibleTiles(order, round(["BRA"], "won")).size).toBe(FLAG_TILES);
    expect(visibleTiles(order, round([], "lost")).size).toBe(FLAG_TILES);
  });
});
