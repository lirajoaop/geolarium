import { geoOrthographic, geoPath } from "d3-geo";
import type { MultiLineString } from "geojson";
import { mesh } from "topojson-client";
import type { Topology } from "topojson-specification";
import { describe, expect, it } from "vitest";
import data from "@/data/world.json";
import { cameraFor, drawLines, type Camera } from "./camera";
import { toLine, type Line } from "./spin";
import type { Rotation } from "./versor";
import { loadDetailed } from "./world";

/** Every piece drawn, as its points. */
function drawn(lines: Line[], camera: Camera, closed: boolean): [number, number][][] {
  const pieces: [number, number][][] = [];
  drawLines(
    {
      moveTo: (x, y) => void pieces.push([[x, y]]),
      lineTo: (x, y) => void pieces.at(-1)!.push([x, y]),
    },
    lines,
    camera,
    closed,
  );
  return pieces;
}

const twiceArea = (ring: [number, number][]) =>
  ring.reduce((sum, [x, y], i) => sum + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * y, 0);
const length = (line: [number, number][]) =>
  line.reduce((sum, [x, y], i) => (i ? sum + Math.hypot(x - line[i - 1][0], y - line[i - 1][1]) : 0), 0);

const radius = 200;
const centre: [number, number] = [210, 230];
const views: Rotation[] = [[0, 0, 0], [40, -25, 12], [-100, 60, -35], [170, -70, 80], [90, 85, 0], [-140, 5, 170]];
const pathFrom = (view: Rotation, scale = radius) =>
  geoPath(geoOrthographic().scale(scale).translate(centre).rotate(view).precision(0.1));
const ring = (points: [number, number][]) => [toLine(points)];

describe("drawLines", () => {
  it("puts the points in view where d3 does", () => {
    for (const view of views) {
      const projection = geoOrthographic().scale(radius).translate(centre).rotate(view);
      const point: [number, number] = [5 - view[0], 10 - view[1]];
      const [[[x, y]]] = drawn([toLine([point, point])], cameraFor(view, radius, centre), false);
      const expected = projection(point)!;
      expect(x).toBeCloseTo(expected[0], 3);
      expect(y).toBeCloseTo(expected[1], 3);
    }
  });

  it("covers the same area as d3 for every country, whole or cut by the horizon", async () => {
    const { countries, rings } = await loadDetailed();
    for (const view of views) {
      const camera = cameraFor(view, radius, centre);
      const path = pathFrom(view);
      for (const [i, f] of countries.entries()) {
        const area = drawn(rings[i], camera, true).reduce((sum, piece) => sum + twiceArea(piece) / 2, 0);
        const expected = path.area(f);
        expect(Math.abs(Math.abs(area) - expected), `${f.id} from ${view}`).toBeLessThan(2 + expected * 0.005);
      }
    }
  });

  it("draws borders as long as d3's", () => {
    const topology = data as unknown as Topology;
    const borders = mesh(topology, topology.objects.countries as never, (a, b) => a !== b) as MultiLineString;
    for (const view of views) {
      const total = drawn(borders.coordinates.map(toLine), cameraFor(view, radius, centre), false).reduce((sum, l) => sum + length(l), 0);
      expect(total / pathFrom(view).measure(borders)).toBeCloseTo(1, 2);
    }
  });

  it("skips what is on the far side", () => {
    const camera = cameraFor([0, 0, 0], radius, centre);
    expect(drawn(ring([[170, 0], [180, 5], [175, 10], [170, 0]]), camera, true)).toEqual([]);
    expect(drawn(ring([[170, 0], [180, 5]]), camera, false)).toEqual([]);
  });

  it("bends a long edge along its arc", () => {
    const [arc] = drawn(ring([[-60, 40], [60, 40]]), cameraFor([0, 0, 0], radius, centre), false);
    const highest = Math.min(...arc.map(([, y]) => y));
    // Halfway, the great circle is at latitude atan(tan 40° / cos 60°).
    expect(highest).toBeCloseTo(centre[1] - radius * Math.sin(Math.atan(Math.tan((40 * Math.PI) / 180) * 2)), 0);
  });

  it("starts a line again where it comes back over the horizon", () => {
    const line = [0, 60, 120, 240, 300, 360].map((lng): [number, number] => [lng, 0]);
    const pieces = drawn(ring(line), cameraFor([0, 0, 0], radius, centre), false);
    expect(pieces).toHaveLength(2);
    expect(pieces[0].at(-1)![0]).toBeCloseTo(centre[0] + radius, 3);
    expect(pieces[1][0][0]).toBeCloseTo(centre[0] - radius, 3);
  });
});
