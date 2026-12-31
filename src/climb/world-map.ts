import type { Geometry } from "geojson";
import { feature } from "topojson-client";
import type { Topology } from "topojson-specification";
import type { Band } from "@/engine/prompts";
import { fetchDetailed } from "@/globe/world";
import { BAND_COLORS, WRONG_COLOR } from "./bands";
import { isInside, outlinesOf, type Outline } from "./outline";
import { placeByNumeric, PLACES, RAD, type Place } from "./places";

const SEA = "#0b4f63";
const OTHER_LAND = "#a39d8a";
const BORDER = "rgba(6,47,56,.55)";
const GUESS_EDGE = "#062f38";
/** Line widths are given for a map this wide. */
const DRAWN_FOR = 4096;
/** Radius of the column of a small country, in degrees. */
const COLUMN = 0.85;

type Shape = { numeric: string; outlines: Outline[]; path: Path2D };
/** The right answers and how rare each is, by ISO numeric. */
export type Bands = ReadonlyMap<string, Band>;

/** The flat map wrapped around the globe of the climb: one picture for the colours, one for what rises. */
export type WorldMap = {
  colors: HTMLCanvasElement;
  mask: HTMLCanvasElement;
  /** Colours the right answers. */
  paint: (bands: Bands) => void;
  /** Outlines the player's answer over what was painted, in red when it was wrong. */
  mark: (guess: Place, right: boolean) => void;
  /** Raises the right answers and lights up the ones of a band. */
  raise: (bands: Bands, picked: Band) => void;
  /** The country at a spot, if any. */
  at: (lat: number, lng: number) => Place | null;
};

function sheet(width: number): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = width / 2;
  return canvas.getContext("2d")!;
}

export async function loadWorldMap(width: number): Promise<WorldMap> {
  const topology = (await fetchDetailed()).default as unknown as Topology;
  const collection = feature(topology, topology.objects.countries) as unknown as { features: { id?: string | number; geometry: Geometry }[] };
  const x = (lng: number) => ((lng + 180) / 360) * width;
  const y = (lat: number) => ((90 - lat) / 360) * width;
  const line = width / DRAWN_FOR;

  const shapes: Shape[] = collection.features.map(({ id, geometry }) => {
    const outlines = outlinesOf(geometry);
    const path = new Path2D();
    for (const outline of outlines) {
      const lngs = outline.map(([lng]) => lng);
      const [west, east] = [Math.min(...lngs), Math.max(...lngs)];
      // What runs past an edge of the map shows on the other one too.
      for (const turn of [-360, 0, 360]) {
        if (east + turn <= -180 || west + turn >= 180) continue;
        outline.forEach(([lng, lat], i) => path[i ? "lineTo" : "moveTo"](x(lng + turn), y(lat)));
        path.closePath();
      }
    }
    return { numeric: String(id), outlines, path };
  });

  const colors = sheet(width);
  const mask = sheet(width);
  const small = PLACES.filter((p) => p.small);

  function column(on: CanvasRenderingContext2D, { lat, lng }: Place) {
    const radius = (COLUMN * width) / 360;
    on.beginPath();
    // Wider near the poles, where the flat map is stretched.
    on.ellipse(x(lng), y(lat), radius / Math.max(0.2, Math.cos(lat * RAD)), radius, 0, 0, 2 * Math.PI);
    on.fill();
  }

  return {
    colors: colors.canvas,
    mask: mask.canvas,
    paint(bands) {
      colors.fillStyle = SEA;
      colors.fillRect(0, 0, width, width / 2);
      colors.lineJoin = "round";
      for (const { numeric, path } of shapes) {
        const band = bands.get(numeric);
        colors.fillStyle = band ? BAND_COLORS[band] : OTHER_LAND;
        colors.fill(path, "evenodd");
      }
      colors.strokeStyle = BORDER;
      colors.lineWidth = 2.2 * line;
      for (const { path } of shapes) colors.stroke(path);
      for (const place of small) {
        const band = bands.get(place.numeric);
        if (!band) continue;
        colors.fillStyle = BAND_COLORS[band];
        column(colors, place);
      }
    },
    mark(guess, right) {
      colors.fillStyle = WRONG_COLOR;
      if (guess.small) {
        if (!right) column(colors, guess);
        return;
      }
      const shape = shapes.find((s) => s.numeric === guess.numeric);
      if (!shape) return;
      if (!right) colors.fill(shape.path, "evenodd");
      colors.strokeStyle = GUESS_EDGE;
      colors.lineWidth = 7 * line;
      colors.stroke(shape.path);
    },
    raise(bands, picked) {
      mask.fillStyle = "#000";
      mask.fillRect(0, 0, width, width / 2);
      const level = (band: Band | undefined) => `rgb(255,${(band ?? 0) * 51},${band === picked ? 255 : 0})`;
      for (const { numeric, path } of shapes) {
        mask.fillStyle = level(bands.get(numeric));
        mask.fill(path, "evenodd");
      }
      for (const place of small) {
        const band = bands.get(place.numeric);
        if (!band) continue;
        mask.fillStyle = level(band);
        column(mask, place);
      }
    },
    at(lat, lng) {
      const shape = shapes.find(({ outlines }) => isInside(outlines, lng, lat));
      return shape ? placeByNumeric(shape.numeric) : null;
    },
  };
}
