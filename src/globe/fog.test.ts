import { geoOrthographic } from "d3-geo";
import { describe, expect, it } from "vitest";
import { fogAlpha, fogDensity, type FogView, paintFog, rotationAxes, spherePoint, valueNoise } from "./fog";
import { cartesian } from "./versor";

const view = (rotate: [number, number, number], size = 64): FogView => ({
  width: size,
  height: size,
  cx: size / 2,
  cy: size / 2,
  scale: size * 0.45,
  axes: rotationAxes(rotate),
});

describe("valueNoise", () => {
  it("stays between 0 and 1 and gives the same value for the same point", () => {
    for (let n = 0; n < 500; n++) {
      const p = [n * 0.731, n * -1.37, n * 0.219] as const;
      const v = valueNoise(...p);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      expect(valueNoise(...p)).toBe(v);
    }
  });

  it("changes smoothly, across lattice cells too", () => {
    for (let x = -3; x < 3; x += 0.01) {
      expect(Math.abs(valueNoise(x + 0.001, 0.5, -1.2) - valueNoise(x, 0.5, -1.2))).toBeLessThan(0.01);
    }
  });

  it("repeats every 256 units, so a long drift never jumps", () => {
    expect(valueNoise(255.75, 3.2, 1.1)).toBeCloseTo(valueNoise(-0.25, 3.2, 1.1), 10);
  });
});

describe("fogDensity", () => {
  it("has thick and thin patches across the globe", () => {
    const densities = [];
    for (let lat = -80; lat <= 80; lat += 10)
      for (let lng = -180; lng < 180; lng += 10) densities.push(fogDensity(cartesian([lng, lat]), 0));
    expect(Math.min(...densities)).toBeLessThan(0.35);
    expect(Math.max(...densities)).toBeGreaterThan(0.65);
  });

  it("drifts slowly: a second barely changes it, a minute does", () => {
    let second = 0;
    let minute = 0;
    for (let lng = -180; lng < 180; lng += 15) {
      const p = cartesian([lng, 20]);
      second = Math.max(second, Math.abs(fogDensity(p, 1) - fogDensity(p, 0)));
      minute = Math.max(minute, Math.abs(fogDensity(p, 60) - fogDensity(p, 0)));
    }
    expect(second).toBeLessThan(0.08);
    expect(minute).toBeGreaterThan(0.1);
  });
});

describe("fogAlpha", () => {
  it("is clear in thin mist and never fully opaque", () => {
    expect(fogAlpha(0)).toBe(0);
    expect(fogAlpha(0.2)).toBe(0);
    expect(fogAlpha(1)).toBeLessThan(1);
    expect(fogAlpha(0.6)).toBeGreaterThan(fogAlpha(0.5));
  });
});

describe("spherePoint", () => {
  it("undoes the orthographic projection", () => {
    const rotate: [number, number, number] = [-47.5, 12.25, 8];
    const v = view(rotate, 400);
    const projection = geoOrthographic().scale(v.scale).translate([v.cx, v.cy]).rotate(rotate);
    let seen = 0;
    for (const lnglat of [[-46.6, -23.5], [10, 50], [120, -5], [-170, 60], [47, -12]] as [number, number][]) {
      const back = projection.invert!(projection(lnglat)!)!;
      if (Math.abs(back[0] - lnglat[0]) > 1e-6) continue; // behind the globe
      const [px, py] = projection(lnglat)!;
      const point = spherePoint(px, py, v)!;
      const expected = cartesian(lnglat);
      for (let i = 0; i < 3; i++) expect(point[i]).toBeCloseTo(expected[i], 9);
      seen++;
    }
    expect(seen).toBeGreaterThanOrEqual(2);
  });

  it("finds nothing off the globe", () => {
    expect(spherePoint(0, 0, view([0, 0, 0]))).toBeNull();
  });
});

describe("paintFog", () => {
  it("paints the colour on the globe, with the density's opacity, and leaves the corners clear", () => {
    const v = view([30, -20, 0]);
    const pixels = new Uint8ClampedArray(v.width * v.height * 4);
    paintFog(pixels, v, [10, 20, 30], 5);
    expect(pixels[3]).toBe(0);
    const centre = (32 * v.width + 32) * 4;
    expect([...pixels.slice(centre, centre + 3)]).toEqual([10, 20, 30]);
    const point = spherePoint(32.5, 32.5, v)!;
    expect(pixels[centre + 3]).toBe(Math.round(255 * fogAlpha(fogDensity(point, 5))));
  });

  it("sticks to the globe: a turned globe shows the same mist over the same place", () => {
    const place: [number, number] = [-50, -10];
    const a = view([50, 10, 0], 101);
    const b = view([20, 0, 0], 101);
    // The place sits at the centre of a; in b it has moved left of the centre, the mist with it.
    const projection = geoOrthographic().scale(b.scale).translate([b.cx, b.cy]).rotate([20, 0, 0]);
    const [bx, by] = projection(place)!;
    const pa = spherePoint(a.cx, a.cy, a)!;
    const pb = spherePoint(bx, by, b)!;
    expect(fogDensity(pb, 0)).toBeCloseTo(fogDensity(pa, 0), 9);
  });

  it("is light enough to repaint a phone-sized layer many times a second", () => {
    const v = view([0, 0, 0], 140);
    const pixels = new Uint8ClampedArray(v.width * v.height * 4);
    paintFog(pixels, v, [255, 255, 255], 0);
    const start = performance.now();
    for (let n = 1; n <= 10; n++) paintFog(pixels, v, [255, 255, 255], n);
    expect((performance.now() - start) / 10).toBeLessThan(25);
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
