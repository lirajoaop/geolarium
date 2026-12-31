import { describe, expect, it } from "vitest";
import type { Round } from "./round";
import { climbGrid, heatEmoji, shareGrid, shareLevels, shareScore } from "./share";

const km = (a: string, b: string) => {
  const table: Record<string, number> = { "ARG:BRA": 0, "PRT:BRA": 5000, "JPN:BRA": 14000 };
  return table[`${a}:${b}`] ?? 0;
};

describe("heatEmoji", () => {
  it("goes from blue to red as the guess warms up", () => {
    expect(heatEmoji(0)).toBe("🟦");
    expect(heatEmoji(0.3)).toBe("🟪");
    expect(heatEmoji(0.5)).toBe("🟨");
    expect(heatEmoji(0.8)).toBe("🟧");
    expect(heatEmoji(1)).toBe("🟥");
  });
});

describe("shareGrid", () => {
  it("colours guesses in play order and ends on green", () => {
    const grid = shareGrid({ target: "BRA", guesses: ["JPN", "PRT", "ARG", "BRA"], status: "won", hints: 0 }, km);
    expect(grid).toBe("🟦🟪🟥🟩");
  });

  it("wraps long games into rows of six", () => {
    const guesses = Array.from({ length: 7 }, () => "JPN");
    expect(shareGrid({ target: "BRA", guesses, status: "playing", hints: 0 }, km).split("\n")).toHaveLength(2);
  });

  it("puts overtime squares on their own line after ⏱️", () => {
    const guesses = ["JPN", "JPN", "JPN", "ARG", "BRA"];
    expect(shareGrid({ target: "BRA", guesses, status: "won", hints: 0 }, km, 3)).toBe("🟦🟦🟦\n⏱️ 🟥🟩");
  });
});

describe("shareScore", () => {
  const round = (n: number, status: "won" | "lost"): Round => ({
    target: "BRA",
    guesses: Array.from({ length: n }, (_, i) => (i === n - 1 && status === "won" ? "BRA" : `X${i}`)),
    status,
    hints: 0,
  });

  it("shows the count within the limit, the extra guesses in overtime, X when given up", () => {
    expect(shareScore(round(7, "won"), 12)).toBe("7/12");
    expect(shareScore(round(12, "won"), 12)).toBe("12/12");
    expect(shareScore(round(16, "won"), 12)).toBe("12/12 +4");
    expect(shareScore(round(5, "lost"), 12)).toBe("X/12");
  });
});

describe("shareLevels", () => {
  it("gives one level per guess, five for the answer", () => {
    expect(shareLevels({ target: "BRA", guesses: ["JPN", "PRT", "ARG", "BRA"], status: "won", hints: 0 }, km)).toEqual([0, 1, 4, 5]);
  });
});

describe("climbGrid", () => {
  it("gives each answer its rarity, and a miss its own mark", () => {
    expect(climbGrid(([1, 2, 3, 4, 5, null] as const).map((band) => ({ band })))).toBe("⬜🟩🟦🟪🟨❌");
  });
});
