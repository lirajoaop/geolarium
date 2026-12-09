import { describe, expect, it } from "vitest";
import { decodeResult, encodeResult, splitShared, type SharedResult } from "./result-code";

describe("result codes", () => {
  it("round-trips a won hot/cold game", () => {
    const result: SharedResult = { mode: "hotcold", number: 12, won: true, levels: [0, 1, 2, 4, 5] };
    expect(encodeResult(result)).toBe("h12w01245");
    expect(decodeResult("h12w01245")).toEqual(result);
  });

  it("round-trips a flag game won in overtime", () => {
    const result: SharedResult = { mode: "flag", number: 12, won: true, levels: [0, 0, 1, 3, 2, 4, 4, 5] };
    expect(decodeResult(encodeResult(result))).toEqual(result);
  });

  it("round-trips a lost flag game", () => {
    const result: SharedResult = { mode: "flag", number: 340, won: false, levels: [0, 0, 1, 3, 2, 4] };
    expect(decodeResult(encodeResult(result))).toEqual(result);
  });

  it("keeps the last 99 squares of very long games", () => {
    const levels = [...Array.from({ length: 120 }, () => 0 as const), 5 as const];
    const code = encodeResult({ mode: "hotcold", number: 1, won: true, levels });
    expect(decodeResult(code)?.levels).toHaveLength(99);
    expect(decodeResult(code)?.levels.at(-1)).toBe(5);
  });

  it.each([
    ["", "empty"],
    ["z12w5", "unknown mode"],
    ["h0w5", "challenge zero"],
    ["h12w0123", "a win that never finds the answer"],
    ["h12w5015", "a win that finds the answer twice"],
    ["h12w51", "a win that goes on after the answer"],
    ["h12x015", "a loss that finds the answer"],
    ["f12x012", "a flag given up before overtime"],
    ["h12w56", "a digit above five"],
  ])("rejects %j (%s)", (code) => {
    expect(decodeResult(code)).toBeNull();
  });
});

describe("splitShared", () => {
  it("keeps a win within the limit whole", () => {
    const levels = [0, 1, 2, 4, 5] as const;
    expect(splitShared({ mode: "hotcold", number: 1, won: true, levels: [...levels] })).toEqual({
      outcome: "won",
      within: [...levels],
      overtime: [],
    });
  });

  it("splits a win in overtime at the mode's limit", () => {
    // Flag's limit is six: the last two squares are overtime.
    const levels = [0, 0, 1, 3, 2, 4, 4, 5] as const;
    const split = splitShared({ mode: "flag", number: 1, won: true, levels: [...levels] });
    expect(split.outcome).toBe("overtime");
    expect(split.within).toEqual([0, 0, 1, 3, 2, 4]);
    expect(split.overtime).toEqual([4, 5]);
  });

  it("calls a loss giving up, with overtime squares if it went past the limit", () => {
    const split = splitShared({ mode: "flag", number: 1, won: false, levels: [0, 0, 1, 3, 2, 4, 4] });
    expect(split.outcome).toBe("gaveUp");
    expect(split.overtime).toEqual([4]);
  });
});
