import { geoOrthographic } from "d3-geo";
import { describe, expect, it } from "vitest";
import { span, toLine, toRings, trace } from "./spin";

function record() {
  const calls: [string, number?, number?][] = [];
  return {
    calls,
    pen: {
      moveTo: (x: number, y: number) => void calls.push(["move", x, y]),
      lineTo: (x: number, y: number) => void calls.push(["line", x, y]),
      closePath: () => void calls.push(["close"]),
    },
  };
}

describe("trace", () => {
  it("puts the points in view where d3 does", () => {
    const points = [[-50, -10], [-40, 5], [-60, 30]];
    const d3 = geoOrthographic().translate([100, 100]).scale(100).rotate([45, -10]);
    const { calls, pen } = record();
    trace(pen, [toLine(points)], 100, 45, -10, true);
    expect(calls.map(([kind]) => kind)).toEqual(["move", "line", "line", "close"]);
    points.forEach((point, i) => {
      const [x, y] = d3(point as [number, number])!;
      expect(calls[i][1]).toBeCloseTo(x, 3);
      expect(calls[i][2]).toBeCloseTo(y, 3);
    });
  });

  it("skips a ring on the far side", () => {
    const { calls, pen } = record();
    trace(pen, [toLine([[170, 0], [180, 5], [175, 10]])], 100, 0, 0, true);
    expect(calls).toEqual([]);
  });

  it("takes a ring that crosses the horizon along the edge of the globe", () => {
    const { calls, pen } = record();
    trace(pen, [toLine([[80, 0], [100, 0], [100, 20]])], 100, 0, 0, true);
    for (const [, x, y] of calls.slice(1, 3)) expect(Math.hypot(x! - 100, y! - 100)).toBeCloseTo(100, 3);
  });

  it("cuts an open line behind the globe", () => {
    const { calls, pen } = record();
    trace(pen, [toLine([[0, 0], [60, 0], [120, 0], [240, 0], [300, 0], [360, 0]])], 100, 0, 0, false);
    expect(calls.map(([kind]) => kind)).toEqual(["move", "line", "move", "line"]);
  });
});

it("measures how far a line reaches", () => {
  expect(span(toLine([[0, 0], [90, 0], [0, 0]]))).toBeCloseTo(Math.SQRT2, 5);
});

it("reads every ring of a country", () => {
  const ring = [[0, 0], [1, 0], [1, 1], [0, 0]];
  expect(toRings({ type: "Polygon", coordinates: [ring] })).toHaveLength(1);
  expect(toRings({ type: "MultiPolygon", coordinates: [[ring, ring], [ring]] })).toHaveLength(3);
  expect(toRings({ type: "Point", coordinates: [0, 0] })).toEqual([]);
});
