import { describe, expect, it } from "vitest";
import { bearing, compassPoint, heading, pointToward } from "./geo";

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

describe("heading", () => {
  it("pairs the bearing with its compass point", () => {
    const h = heading([0, 0], [-10, 0]);
    expect(h.degrees).toBeCloseTo(180);
    expect(h.point).toBe("S");
  });

  it("follows the great circle, not the map: Japan to the USA starts north-east", () => {
    expect(heading([36, 138], [38, -97]).point).toBe("NE");
  });
});

describe("pointToward", () => {
  it("goes east along the equator and north along a meridian", () => {
    const east = pointToward([0, 0], 90, 30);
    expect(east[0]).toBeCloseTo(30);
    expect(east[1]).toBeCloseTo(0);
    const north = pointToward([10, 0], 0, 30);
    expect(north[0]).toBeCloseTo(10);
    expect(north[1]).toBeCloseTo(30);
  });

  it("heads where the bearing says, from anywhere", () => {
    const from: [number, number] = [-47, -15];
    for (const degrees of [0, 45, 90, 180, 270, 337.6]) {
      const [lng, lat] = pointToward(from, degrees);
      // Bearings are computed from [lat, lng] pairs.
      expect(bearing([from[1], from[0]], [lat, lng])).toBeCloseTo(degrees, 6);
    }
  });

  it("wraps the antimeridian", () => {
    expect(pointToward([170, 0], 90, 30)[0]).toBeCloseTo(-160);
  });
});
