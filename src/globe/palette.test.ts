import { describe, expect, it } from "vitest";
import { heatHex, LEVEL_HEX, oklchToHex } from "./palette";

describe("oklchToHex", () => {
  it("maps the ends of lightness to black and white", () => {
    expect(oklchToHex(0, 0, 0)).toBe("#000000");
    expect(oklchToHex(1, 0, 0)).toBe("#ffffff");
  });

  it("matches a known colour", () => {
    // oklch(0.628 0.2577 29.23) is sRGB red.
    expect(oklchToHex(0.628, 0.2577, 29.23)).toBe("#ff0000");
  });
});

describe("heat colours", () => {
  it("gives one hex per shared square", () => {
    expect(LEVEL_HEX).toHaveLength(6);
    LEVEL_HEX.forEach((hex) => expect(hex).toMatch(/^#[0-9a-f]{6}$/));
    expect(heatHex(0)).not.toBe(heatHex(1));
  });
});
