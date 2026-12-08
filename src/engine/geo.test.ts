import { describe, expect, it } from "vitest";
import { bearing, compassPoint } from "./geo";

describe("bearing", () => {
  it("points along the meridian and the equator", () => {
    expect(bearing([0, 0], [10, 0])).toBeCloseTo(0);
    expect(bearing([0, 0], [0, 10])).toBeCloseTo(90);
    expect(bearing([10, 0], [0, 0])).toBeCloseTo(180);
    expect(bearing([0, 10], [0, 0])).toBeCloseTo(270);
  });

  it("sends Brazil north-east to Portugal", () => {
    expect(compassPoint(bearing([-10, -55], [39.5, -8]))).toBe("NE");
  });
});

describe("compassPoint", () => {
  it("rounds to the nearest of eight points and wraps around north", () => {
    expect(compassPoint(0)).toBe("N");
    expect(compassPoint(22)).toBe("N");
    expect(compassPoint(23)).toBe("NE");
    expect(compassPoint(350)).toBe("N");
    expect(compassPoint(-90)).toBe("W");
  });
});
