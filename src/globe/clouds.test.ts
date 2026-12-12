import { geoContains, geoOrthographic } from "d3-geo";
import type { Feature, Geometry } from "geojson";
import { feature } from "topojson-client";
import type { Topology } from "topojson-specification";
import { describe, expect, it } from "vitest";
import world from "../data/world.json";
import { CLOUD_SPRITES, cloudPuffs, rotationAxes } from "./clouds";
import { cartesian } from "./versor";

const topology = world as unknown as Topology;
const countries = (feature(topology, topology.objects.countries) as unknown as { features: Feature<Geometry>[] }).features;
const byId = (id: string) => countries.find((f) => String(f.id) === id)!;

describe("cloudPuffs", () => {
  it("covers every country on the map with at least one puff", () => {
    for (const country of countries) expect(cloudPuffs(country).length).toBeGreaterThan(0);
  });

  it("places grid puffs inside the country", () => {
    for (const id of ["076", "643", "250", "036"]) {
      const country = byId(id);
      for (const puff of cloudPuffs(country)) expect(geoContains(country, puff.lnglat)).toBe(true);
    }
  });

  it("gives a country the same clouds every time", () => {
    expect(cloudPuffs(byId("076"))).toEqual(cloudPuffs(byId("076")));
  });

  it("covers large countries with more, wider puffs than small ones", () => {
    const brazil = cloudPuffs(byId("076"));
    const portugal = cloudPuffs(byId("620"));
    expect(brazil.length).toBeGreaterThan(portugal.length);
    expect(Math.max(...brazil.map((p) => p.radius))).toBeGreaterThan(Math.max(...portugal.map((p) => p.radius)));
  });

  it("keeps the whole world light enough to draw every frame", () => {
    const total = countries.reduce((sum, c) => sum + cloudPuffs(c).length, 0);
    expect(total).toBeLessThan(2500);
  });

  it("picks valid sprites and opacities", () => {
    for (const puff of cloudPuffs(byId("643"))) {
      expect(puff.sprite).toBeGreaterThanOrEqual(0);
      expect(puff.sprite).toBeLessThan(CLOUD_SPRITES);
      expect(puff.alpha).toBeGreaterThan(0);
      expect(puff.alpha).toBeLessThanOrEqual(1);
    }
  });
});

describe("rotationAxes", () => {
  it("places points where the orthographic projection does", () => {
    const rotate: [number, number, number] = [-47.5, 12.25, 8];
    const projection = geoOrthographic().scale(200).translate([300, 250]).rotate(rotate);
    const [x, y, z] = rotationAxes(rotate);
    let seen = 0;
    for (const point of [[-46.6, -23.5], [10, 50], [120, -5], [-170, 60]] as [number, number][]) {
      const [a, b, c] = cartesian(point);
      const v = [0, 1, 2].map((i) => a * x[i] + b * y[i] + c * z[i]);
      if (v[0] <= 0) continue;
      const [px, py] = projection(point)!;
      expect(300 + 200 * v[1]).toBeCloseTo(px, 6);
      expect(250 - 200 * v[2]).toBeCloseTo(py, 6);
      seen++;
    }
    expect(seen).toBeGreaterThanOrEqual(2);
  });
});
