import type { Geometry } from "geojson";
import { feature } from "topojson-client";
import type { Topology } from "topojson-specification";
import { describe, expect, it } from "vitest";
import world from "@/data/world.json";
import { countries, needsDot } from "@/lib/game-data";
import { isInside, outlinesOf, unwrap } from "./outline";
import { PLACES } from "./places";

const topology = world as unknown as Topology;
const shapes = feature(topology, topology.objects.countries) as unknown as { features: { id?: string; geometry: Geometry }[] };
const outlines = shapes.features.map((f) => ({ id: String(f.id), lines: outlinesOf(f.geometry) }));
const at = (lng: number, lat: number) => outlines.filter(({ lines }) => isInside(lines, lng, lat)).map(({ id }) => countries.find((c) => c.numeric === id)?.id);

describe("outlines", () => {
  it("follows a line across the antimeridian", () => {
    expect(unwrap([[170, 0], [-170, 0], [-170, 10], [170, 10], [170, 0]])).toEqual([[170, 0], [190, 0], [190, 10], [170, 10], [170, 0]]);
  });

  it("closes a line around the pole", () => {
    expect(unwrap([[-180, -70], [-60, -70], [60, -70], [180, -70]]).slice(-2)).toEqual([[180, -90], [-180, -90]]);
  });

  it("finds the country under a tap", () => {
    expect(at(-47.9, -15.8)).toEqual(["BRA"]);
    expect(at(2.3, 48.8)).toEqual(["FRA"]);
    // French Guiana is part of France, and Chukotka of Russia lies past the antimeridian.
    expect(at(-53, 4)).toEqual(["FRA"]);
    expect(at(-175, 66.5)).toEqual(["RUS"]);
    expect(at(178, 66.5)).toEqual(["RUS"]);
    // Lesotho is a hole in South Africa.
    expect(at(28.2, -29.5)).toEqual(["LSO"]);
    expect(at(-30, 0)).toEqual([]);
  });

  it("draws every country that is not a column", () => {
    const drawn = new Set(outlines.filter(({ lines }) => lines.length).map(({ id }) => id));
    expect(PLACES.filter((p) => !p.small && !drawn.has(p.numeric))).toEqual([]);
    expect(countries.filter((c) => needsDot(c) && !PLACES.find((p) => p.id === c.id)!.small)).toEqual([]);
  });
});
