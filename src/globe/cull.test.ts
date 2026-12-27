import { geoOrthographic, geoPath } from "d3-geo";
import type { Feature, Geometry, MultiLineString } from "geojson";
import { feature, mesh } from "topojson-client";
import type { Topology } from "topojson-specification";
import { describe, expect, it } from "vitest";
import data from "@/data/world.json";
import { capOf, cappedLines, linesIn, meets, visibleCap } from "./cull";
import { toLine, toRings } from "./spin";
import type { Rotation } from "./versor";

const topology = data as unknown as Topology;
const object = topology.objects.countries;
const countries = (feature(topology, object) as unknown as { features: Feature<Geometry>[] }).features;
const caps = countries.map((f) => capOf(toRings(f.geometry)));
const borders = mesh(topology, object as never, (a, b) => a !== b) as MultiLineString;
const capped = cappedLines(borders);

const [width, height] = [400, 300];
const views: { rotation: Rotation; radius: number; centre: [number, number] }[] = [];
for (const lng of [-150, -75, 0, 60, 135]) {
  for (const lat of [-80, -20, 25, 85]) {
    views.push({ rotation: [lng, lat, 10], radius: 140, centre: [200, 150] });
    views.push({ rotation: [lng, lat, 0], radius: 1400, centre: [200, 150] });
    // The horizon: a wide globe centred below the frame.
    views.push({ rotation: [lng, lat, 0], radius: 420, centre: [200, 480] });
  }
}

/** Whether an SVG path has a point inside the frame. */
const inFrame = (d: string | null) =>
  [...(d ?? "").matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)].some(
    ([, x, y]) => Number(x) >= 0 && Number(x) <= width && Number(y) >= 0 && Number(y) <= height,
  );

describe("what a view leaves out", () => {
  it("never includes a country or a border with a point in the frame", () => {
    for (const { rotation, radius, centre } of views) {
      const path = geoPath(geoOrthographic().scale(radius).translate(centre).rotate(rotation).precision(0.4));
      const view = visibleCap(rotation, radius, centre, width, height);
      countries.forEach((f, i) => {
        if (!meets(caps[i], view)) expect(inFrame(path(f)), `${f.id} from ${rotation}`).toBe(false);
      });
      const kept = new Set(linesIn(capped, view));
      borders.coordinates.forEach((line, i) => {
        if (!kept.has(capped.lines[i])) expect(inFrame(path({ type: "LineString", coordinates: line }))).toBe(false);
      });
    }
  });

  it("is most of the map over the Pacific, or anywhere once zoomed in", () => {
    const share = (rotation: Rotation, radius: number) => {
      const view = visibleCap(rotation, radius, [200, 150], width, height);
      return caps.filter((cap) => meets(cap, view)).length / caps.length;
    };
    expect(share([150, 0, 0], 140)).toBeLessThan(0.5);
    expect(share([0, -20, 0], 1400)).toBeLessThan(0.3);
  });
});

describe("capOf", () => {
  it("holds every point of the shape", () => {
    const cap = capOf([toLine([[0, 0], [90, 0]])]);
    expect(cap.radius).toBeCloseTo(Math.PI / 4);
  });

  it("takes the whole globe for a shape wider than half of it", () => {
    const cap = capOf([toLine([[0, 0], [120, 0], [-120, 0]])]);
    expect(cap.radius).toBe(Math.PI);
  });
});
