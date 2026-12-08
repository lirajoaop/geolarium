import { describe, expect, it } from "vitest";
import { heatEmoji, shareGrid, shareLevels } from "./share";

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
    const grid = shareGrid({ target: "BRA", guesses: ["JPN", "PRT", "ARG", "BRA"], status: "won" }, km);
    expect(grid).toBe("🟦🟪🟥🟩");
  });

  it("wraps long games into rows of eight", () => {
    const guesses = Array.from({ length: 9 }, () => "JPN");
    expect(shareGrid({ target: "BRA", guesses, status: "playing" }, km).split("\n")).toHaveLength(2);
  });
});

describe("shareLevels", () => {
  it("gives one level per guess, five for the answer", () => {
    expect(shareLevels({ target: "BRA", guesses: ["JPN", "PRT", "ARG", "BRA"], status: "won" }, km)).toEqual([0, 1, 4, 5]);
  });
});
