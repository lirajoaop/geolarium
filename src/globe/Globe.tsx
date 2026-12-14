"use client";

import {
  geoContains,
  geoDistance,
  geoGraticule10,
  geoInterpolate,
  geoOrthographic,
  geoPath,
  type GeoContext,
  type GeoPermissibleObjects,
  type GeoProjection,
} from "d3-geo";
import { useEffect, useId, useRef, useState } from "react";
import { feature, mesh } from "topojson-client";
import type { Feature, Geometry, MultiLineString } from "geojson";
import type { Topology } from "topojson-specification";
import { FOG_RADIUS, paintFog, rotationAxes, type FogView } from "./fog";
import { frame, lean, unlean } from "./horizon";
import {
  BALLOON,
  BALLOON_BOB,
  BALLOON_FLAME,
  BALLOON_FRAME,
  BALLOON_SCARF,
  CANVAS,
  CLOUD,
  FOG,
  FX,
  GLOBE,
  HORIZON_GLOBE,
  LABEL,
  SKY,
  ZOOM_BUTTON,
} from "./styles";
import {
  cartesian,
  delta,
  fromRotation,
  multiply,
  slerp,
  toRotation,
  type Quaternion,
  type Rotation,
  type Vec3,
} from "./versor";

export type GlobeDot = {
  lnglat: [number, number];
  color: string;
  /** ISO numeric, for tap-to-name. */
  numeric: string;
  /** Tappable but not drawn. */
  hidden?: boolean;
  /** Drawn as a ring around the spot instead of a filled dot. */
  ring?: boolean;
};

/** A teardrop pin on a guess. */
export type GlobePin = {
  lnglat: [number, number];
  color: string;
  /** ISO numeric, for tap-to-name. */
  numeric: string;
};

/** An arrow on the globe from one point towards another, along the great circle. */
export type GlobeArrow = { from: [number, number]; to: [number, number]; color: string };

/** A hot-air balloon that flies to every focus point and floats at a height. */
export type GlobeBalloon = {
  /** 1 high in the sky to 0 landed. */
  altitude: number;
  /** Colour of the burner's flame. */
  flame: string;
  /** Played when the balloon arrives at a new focus: leaves for a find, a roar for warmer, a shiver for colder. */
  trend: "found" | "warmer" | "colder" | null;
};

type Props = {
  /** Fill colour by ISO numeric id (world-atlas ids). */
  fills: ReadonlyMap<string, string>;
  /** Markers for countries too small to see, drawn with a minimum radius. */
  dots: readonly GlobeDot[];
  /** Guess pins, drawn above everything else on the map. */
  pins?: readonly GlobePin[];
  /** An arrow pointing the way, hidden while the balloon is flying. */
  arrow?: GlobeArrow | null;
  /** A balloon that follows the focus point; none when absent. */
  balloon?: GlobeBalloon | null;
  /**
   * The horizon camera: the globe sits low as a curved horizon under a sky, the
   * focus standing on it. A drag eases back to the full globe; the next focus
   * brings the horizon back.
   */
  horizon?: boolean;
  /** When given, a drifting mist veils every country outside it (ISO numeric ids), borders showing through. */
  discovered?: ReadonlySet<string>;
  /** Countries whose fog lifts in an animation; a new array plays it again. */
  unveil?: readonly string[];
  /** Where to turn (and optionally zoom) to; a new object turns again. */
  focus: { lnglat: [number, number]; zoom?: number } | null;
  label: string;
  /** Country name by ISO numeric id, shown when the player taps it; null to say nothing. */
  nameOf: (numeric: string) => string | null;
  /** Called with the ISO numeric id of a tapped country. */
  onPick?: (numeric: string) => void;
  zoomInLabel: string;
  zoomOutLabel: string;
};

type World = { countries: Feature<Geometry>[]; borders: MultiLineString };

const MIN_ZOOM = 1;
const MAX_ZOOM = 14;
const KEY_STEP = 10;
const DOT_RADIUS = 4.5;
/** A press that moves less than this, in CSS pixels, is a tap, not a drag. */
const TAP_SLOP = 6;
const TAP_MAX_MS = 500;
const LABEL_MS = 2500;
const PIN_HEAD = 7;
const PIN_RISE = 19;
/** Below this diameter, in CSS pixels (a phone), the arrow towards the answer is drawn smaller. */
const SMALL_GLOBE = 480;
/** Balloon width as a share of the globe's diameter, and its bounds in CSS pixels. */
const BALLOON_SHARE = 0.16;
const BALLOON_MIN = 44;
const BALLOON_MAX = 84;
/** Height of the balloon's artwork per unit of width. */
const BALLOON_ASPECT = 1.4;
/** How far above its point the balloon floats at altitude 1, as a share of the globe's diameter. */
const BALLOON_CEILING = 0.28;
/** Room kept above the balloon at its highest in the horizon view, in CSS pixels. */
const SKY_MARGIN = 14;
const TILT_MS = 380;
/** Clouds in the horizon's sky: width, height from the top, seconds to cross, and where they rest without motion. */
const CLOUDS = [
  { width: "22%", top: "16%", seconds: 46, delay: -12, rest: "62cqw" },
  { width: "15%", top: "30%", seconds: 64, delay: -40, rest: "8cqw" },
  { width: "30%", top: "7%", seconds: 80, delay: -5, rest: "24cqw" },
];
/** The fog starts lifting once a turn towards the country is mostly done, and takes this long. */
const UNVEIL_DELAY = 600;
const UNVEIL_MS = 1400;
/** How often the mist repaints as it drifts on its own; it moves a few pixels a second. */
const FOG_FPS = 12;
/** Width of the parting in the mist along each border, in CSS pixels. */
const BORDER_GAP = 2.5;
/** Small countries are circled by a ring this wide, a pip marking the spot. */
const RING_RADIUS = 8;
const SHADOW = "#0e1a19";
const ENVELOPE = "M50 4C82 4 96 28 94 52C92 74 72 90 60 100H40C28 90 8 74 6 52C4 28 18 4 50 4Z";
const LEAF_COLORS = ["#1f6f5c", "#52c2a3", "#e6d6a8", "#a8743a", "#b5dccd"];
const FROST_COLORS = ["#e8eef5", "#c9d6e3", "#b9c6d6"];

let worldPromise: Promise<World> | null = null;

/** The map is fetched once, as its own chunk, only on screens with a globe. */
function loadWorld(): Promise<World> {
  worldPromise ??= import("@/data/world.json").then((module) => {
    const topology = module.default as unknown as Topology;
    const object = topology.objects.countries;
    const collection = feature(topology, object) as unknown as { features: Feature<Geometry>[] };
    return { countries: collection.features, borders: mesh(topology, object as never, (a, b) => a !== b) };
  });
  return worldPromise;
}

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Canvas can't read CSS variables, so "var(--x)" colours are resolved here. */
function resolveColor(color: string): string {
  const match = /^var\((--[\w-]+)\)$/.exec(color);
  return match ? cssVar(match[1]) : color;
}

/** Cosine of the angle between a point and the centre of the view: 1 facing the viewer, below 0 behind the globe. */
function facing(lnglat: [number, number], [l, p]: Rotation): number {
  const v = cartesian(lnglat);
  const centre = cartesian([-l, -p]);
  return v[0] * centre[0] + v[1] * centre[1] + v[2] * centre[2];
}

/** Whether a point is on the hemisphere facing the viewer. */
function isVisible(lnglat: [number, number], rotation: Rotation): boolean {
  return facing(lnglat, rotation) > 0;
}

/** Lets d3 draw into a Path2D, a shape that can be filled again, elsewhere, without projecting it twice. */
function pathContext(shape: Path2D): GeoContext {
  return {
    moveTo: (x, y) => shape.moveTo(x, y),
    lineTo: (x, y) => shape.lineTo(x, y),
    closePath: () => shape.closePath(),
    arc: (x, y, r, start, end, ccw) => shape.arc(x, y, r, start, end, ccw),
    beginPath: () => {},
  };
}

/**
 * The mist over veiled countries, on its own canvas above the globe so its
 * drift repaints only the mist. The noise is worked out on a small layer
 * (the noise canvas) and cut to the countries' shapes by a mask at full
 * resolution, so it never spills into the sea.
 */
type Fog = {
  noise: HTMLCanvasElement | null;
  pixels: ImageData | null;
  mask: HTMLCanvasElement | null;
  /** The globe as the noise layer sees it; null with no mist to draw. */
  view: FogView | null;
  /** Device pixels per pixel of the noise layer. */
  toDevice: number;
  color: [number, number, number];
  /** When it was last painted, in performance.now() time. */
  painted: number;
  /** Whether the globe is on screen; the drift stops while it is not. */
  visible: boolean;
};

/** Paints the mist as it looks at a given time: the noise, cut to the mask. */
function paintMist(fog: Fog, overlay: HTMLCanvasElement, now: number): void {
  const out = overlay.getContext("2d");
  if (!out) return;
  out.setTransform(1, 0, 0, 1, 0, 0);
  out.clearRect(0, 0, overlay.width, overlay.height);
  fog.painted = now;
  const { view, mask } = fog;
  if (!view || !mask) return;
  const noise = (fog.noise ??= document.createElement("canvas"));
  if (noise.width !== view.width || noise.height !== view.height) {
    noise.width = view.width;
    noise.height = view.height;
    fog.pixels = null;
  }
  const layer = noise.getContext("2d");
  if (!layer) return;
  fog.pixels ??= layer.createImageData(view.width, view.height);
  paintFog(fog.pixels.data, view, fog.color, reducedMotion() ? 0 : now / 1000);
  layer.putImageData(fog.pixels, 0, 0);
  out.drawImage(noise, 0, 0, view.width * fog.toDevice, view.height * fog.toDevice);
  out.globalCompositeOperation = "destination-in";
  out.drawImage(mask, 0, 0);
  out.globalCompositeOperation = "source-over";
}

/** An opaque CSS colour as red, green and blue; the canvas hands it back as #rrggbb. */
function rgbOf(ctx: CanvasRenderingContext2D, color: string): [number, number, number] {
  ctx.fillStyle = color;
  const hex = parseInt(String(ctx.fillStyle).slice(1), 16) || 0;
  return [hex >> 16, (hex >> 8) & 255, hex & 255];
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

type View = { rotation: Rotation; zoom: number; tilt: number };

/** The projection for a state of the globe in a width × height frame, and the rotation it draws with. */
function projectionFor(width: number, height: number, { rotation, zoom, tilt }: View) {
  const f = frame(width, height, zoom, tilt);
  const view = lean(rotation, f.lean);
  return { projection: geoOrthographic().scale(f.radius).translate(f.centre).rotate(view), view, lean: f.lean };
}

/** Eases between the full globe (0) and the horizon (1). */
function tiltTo(s: { tilt: number; tiltAnimation: number }, to: number, redraw: () => void) {
  cancelAnimationFrame(s.tiltAnimation);
  const from = s.tilt;
  if (from === to) return;
  if (reducedMotion()) {
    s.tilt = to;
    redraw();
    return;
  }
  const begin = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - begin) / TILT_MS));
    s.tilt = from + (to - from) * easeInOut(t);
    redraw();
    if (t < 1) s.tiltAnimation = requestAnimationFrame(step);
  };
  s.tiltAnimation = requestAnimationFrame(step);
}

const samePoint = (a: [number, number], b: [number, number]) => a[0] === b[0] && a[1] === b[1];

/** A teardrop pin whose tip is at (x, y). */
function drawPin(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  colors: { fill: string; ink: string; paper: string },
) {
  const r = PIN_HEAD;
  const hy = y - PIN_RISE;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.bezierCurveTo(x - 2, y - 7, x - r, hy + 6, x - r, hy);
  ctx.arc(x, hy, r, Math.PI, 0);
  ctx.bezierCurveTo(x + r, hy + 6, x + 2, y - 7, x, y);
  ctx.closePath();
  ctx.fillStyle = colors.fill;
  ctx.fill();
  ctx.strokeStyle = colors.ink;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, hy, 2.6, 0, Math.PI * 2);
  ctx.fillStyle = colors.paper;
  ctx.fill();
}

/** An arrow leaving the point `from`, aimed where the great circle to `to` heads on screen. */
function drawArrow(
  ctx: CanvasRenderingContext2D,
  projection: GeoProjection,
  arrow: GlobeArrow,
  ink: string,
  length: number,
  stroke: number,
) {
  const d = geoDistance(arrow.from, arrow.to);
  if (d === 0) return;
  const a = projection(arrow.from);
  const b = projection(geoInterpolate(arrow.from, arrow.to)(Math.min(1, 0.05 / d)));
  if (!a || !b) return;
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!l) return;
  const ux = (b[0] - a[0]) / l;
  const uy = (b[1] - a[1]) / l;
  const gap = 12 * stroke;
  const sx = a[0] + ux * gap;
  const sy = a[1] + uy * gap;
  const ex = a[0] + ux * (gap + length);
  const ey = a[1] + uy * (gap + length);
  const head = Math.min(14 * stroke, length * 0.35);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const [width, color] of [
    [9 * stroke, ink],
    [5 * stroke, arrow.color],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.moveTo(ex - ux * head - uy * head * 0.7, ey - uy * head + ux * head * 0.7);
    ctx.lineTo(ex, ey);
    ctx.lineTo(ex - ux * head + uy * head * 0.7, ey - uy * head - ux * head * 0.7);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  ctx.lineCap = "butt";
  ctx.lineJoin = "miter";
}

/** Throws little shapes out from a point: leaves for a landing, frost for a colder guess, sparks for a warmer one. */
function burst(layer: HTMLElement, x: number, y: number, count: number, colors: string[], spread: number, up: boolean) {
  for (let i = 0; i < count; i++) {
    const el = document.createElement("i");
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.background = colors[i % colors.length];
    layer.append(el);
    const angle = up ? -Math.PI / 2 + (Math.random() - 0.5) * 1.2 : Math.random() * Math.PI * 2;
    const d = spread * (0.4 + Math.random() * 0.8);
    const dx = Math.cos(angle) * d;
    const dy = Math.sin(angle) * d - (up ? 0 : spread * 0.4);
    el.animate(
      [
        { transform: "translate(0,0) rotate(0deg) scale(1)", opacity: 1 },
        { transform: `translate(${dx}px,${dy}px) rotate(${Math.random() * 540}deg)`, opacity: 1, offset: 0.6 },
        { transform: `translate(${dx * 1.1}px,${dy + spread * 0.7}px) rotate(${Math.random() * 720}deg) scale(0.6)`, opacity: 0 },
      ],
      { duration: 1300 + Math.random() * 700, easing: "cubic-bezier(.2,.7,.4,1)" },
    ).onfinish = () => el.remove();
  }
}

/** The balloon's reaction on arrival: leaves for a find, a roar for warmer, a shiver for colder. */
function celebrate(el: HTMLElement, layer: HTMLElement, [x, y]: [number, number], { trend, flame }: GlobeBalloon) {
  if (!trend) return;
  const size = el.offsetWidth;
  const mood = trend === "found" ? "is-landed" : trend === "warmer" ? "is-roaring" : "is-shivering";
  el.classList.remove(mood);
  void el.offsetWidth; // restart the animation
  el.classList.add(mood);
  setTimeout(() => el.classList.remove(mood), 1100);
  if (trend === "found") burst(layer, x, y, 46, LEAF_COLORS, size * 1.7, false);
  else if (trend === "warmer") burst(layer, x, y - size * 0.25, 12, [resolveColor(flame), "#fff3c4"], size * 0.7, true);
  else burst(layer, x, y, 8, FROST_COLORS, size * 0.5, false);
}

/**
 * An orthographic globe on a canvas. Drag rotates it with quaternions,
 * wheel or pinch zooms, and the arrow and +/- keys do both from a keyboard.
 * Optionally it carries guess pins, an arrow towards the answer and a balloon
 * that flies to each focus point, and can look at the focus as a horizon.
 */
export default function Globe({
  fills,
  dots,
  discovered,
  unveil,
  pins,
  arrow,
  balloon,
  horizon = false,
  focus,
  label,
  nameOf,
  onPick,
  zoomInLabel,
  zoomOutLabel,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fogRef = useRef<HTMLCanvasElement>(null);
  const balloonRef = useRef<HTMLDivElement>(null);
  const fxRef = useRef<HTMLDivElement>(null);
  const [world, setWorld] = useState<World | null>(null);
  const state = useRef({
    rotation: [20, -15, 0] as Rotation,
    zoom: 1,
    /** 0 the full globe, 1 the horizon. */
    tilt: horizon ? 1 : 0,
    frame: 0,
    animation: 0,
    tiltAnimation: 0,
    /** Where the balloon floats once it has arrived; null until its first flight. */
    balloonAt: null as [number, number] | null,
    altitude: 1,
    /** The balloon's trip in progress, t from 0 to 1. */
    flight: null as { from: [number, number]; to: [number, number]; t: number; altitude: number } | null,
    /** Basket position in CSS pixels, for effects. */
    basket: [0, 0] as [number, number],
    /** When each lifting fog started to fade, by ISO numeric id. */
    lifting: new Map<string, number>(),
    unveilFrame: 0,
    fog: { noise: null, pixels: null, mask: null, view: null, toDevice: 1, color: [0, 0, 0], painted: 0, visible: true } as Fog,
  });
  const drawRef = useRef<() => void>(() => {});
  const [picked, setPicked] = useState<{ name: string; x: number; y: number } | null>(null);
  // Read by the pointer handlers and animations, which are attached once.
  const latest = useRef({ world, dots, pins, nameOf, onPick, balloon, horizon });
  useEffect(() => {
    latest.current = { world, dots, pins, nameOf, onPick, balloon, horizon };
  });
  // The focus the globe mounted with: arriving there is a restore, not a new guess, so it plays no effect.
  const [mountFocus] = useState(focus);
  const hasBalloon = Boolean(balloon);
  const shadeId = useId();
  const envelopeId = useId();
  useEffect(() => {
    if (!picked) return;
    const timer = setTimeout(() => setPicked(null), LABEL_MS);
    return () => clearTimeout(timer);
  }, [picked]);

  useEffect(() => {
    let alive = true;
    loadWorld().then((w) => alive && setWorld(w));
    return () => {
      alive = false;
    };
  }, []);

  // Drawing: re-created when the data changes, scheduled once per frame.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !world) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const s = state.current;
    const graticule = geoGraticule10();

    /** Places the balloon over its point. */
    const placeBalloon = (
      projection: GeoProjection,
      view: Rotation,
      width: number,
      height: number,
    ): void => {
      const el = balloonRef.current;
      if (!el) return;
      const centre: [number, number] = [-s.rotation[0], -s.rotation[1]];
      const point = s.flight
        ? geoInterpolate(s.flight.from, s.flight.to)(s.flight.t)
        : (s.balloonAt ?? centre);
      const size = Math.min(width, height);
      const w = Math.min(BALLOON_MAX, Math.max(BALLOON_MIN, size * BALLOON_SHARE));
      const h = w * BALLOON_ASPECT;
      const [x, y] = projection(point) ?? [width / 2, height / 2];
      // Over the horizon the whole sky above the point is the balloon's to climb.
      const ceiling = size * BALLOON_CEILING;
      const sky = Math.max(ceiling, y - h - SKY_MARGIN);
      const reach = ceiling + (sky - ceiling) * s.tilt;
      const lift = Math.min(Math.max(0, s.altitude) * reach, Math.max(ceiling * 1.3, y - h));
      // Fade out as the point turns away towards the rim, gone once it is behind.
      const opacity = Math.min(1, Math.max(0, (facing(point, view) - 0.05) / 0.25));
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      el.style.transform = `translate(${x - w / 2}px, ${y - h - lift + 2}px)`;
      el.style.opacity = String(opacity);
      s.basket = [x, y - lift - w * 0.15];
      // Its shadow on the ground ties the balloon to the place below it.
      const altitude = Math.min(1, Math.max(0, s.altitude));
      ctx.save();
      ctx.globalAlpha = opacity * (0.32 - 0.18 * altitude);
      ctx.beginPath();
      ctx.ellipse(x, y, w * (0.42 - 0.17 * altitude), w * (0.14 - 0.06 * altitude), 0, 0, Math.PI * 2);
      ctx.fillStyle = SHADOW;
      ctx.fill();
      ctx.restore();
    };

    const draw = () => {
      const { width, height } = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr);
      if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const { projection, view } = projectionFor(width, height, s);
      projection.precision(0.4);
      const path = geoPath(projection, ctx);
      const sphere = { type: "Sphere" } as GeoPermissibleObjects;

      if (horizon) {
        // A thin glow of atmosphere around the rim, against the sky.
        const [cx, cy] = projection.translate();
        const r = projection.scale();
        // The canvas hands an opaque colour back as #rrggbb, to which a zero alpha can be added.
        ctx.fillStyle = cssVar("--atmosphere");
        const air = String(ctx.fillStyle);
        const glow = ctx.createRadialGradient(cx, cy, r * 0.96, cx, cy, r * 1.08);
        glow.addColorStop(0, air);
        glow.addColorStop(1, `${air}00`);
        ctx.save();
        ctx.globalAlpha = 0.35;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 1.08, 0, Math.PI * 2);
        ctx.fillStyle = glow;
        ctx.fill();
        ctx.restore();
      }

      ctx.beginPath();
      path(sphere);
      ctx.fillStyle = cssVar("--ocean");
      ctx.fill();

      ctx.beginPath();
      path(graticule);
      ctx.strokeStyle = cssVar("--graticule");
      ctx.lineWidth = 0.6;
      ctx.stroke();

      // Fog: a mist over undiscovered countries, fading away over those being unveiled, none elsewhere.
      const now = performance.now();
      const veiled = (numeric: string) => discovered !== undefined && !discovered.has(numeric);
      const fogOf = (numeric: string): number => {
        if (veiled(numeric)) return 1;
        const begin = s.lifting.get(numeric);
        if (begin === undefined) return 0;
        return 1 - easeOut(Math.min(1, Math.max(0, (now - begin) / UNVEIL_MS)));
      };
      const fogged = discovered !== undefined || s.lifting.size > 0;
      const land = cssVar("--land");

      // Veiled countries are projected once, into a shape for the ground under the mist and for its mask.
      const veil = new Path2D();
      const veilPath = geoPath(projection, pathContext(veil));
      const lifting: { shape: Path2D; fog: number }[] = [];
      ctx.beginPath();
      for (const f of world.countries) {
        const numeric = String(f.id);
        if (veiled(numeric)) {
          veilPath(f);
          continue;
        }
        path(f);
        const fog = fogOf(numeric);
        if (fog > 0) {
          const shape = new Path2D();
          geoPath(projection, pathContext(shape))(f);
          lifting.push({ shape, fog });
        }
      }
      ctx.fillStyle = land;
      ctx.fill();

      world.countries.forEach((f) => {
        const numeric = String(f.id);
        const color = fills.get(numeric);
        if (!color || veiled(numeric)) return;
        ctx.beginPath();
        path(f);
        ctx.fillStyle = resolveColor(color);
        ctx.fill();
      });

      if (fogged) {
        // The ground under the mist, darker than the land; it thins away with the mist over a country being unveiled.
        ctx.save();
        ctx.fillStyle = cssVar("--fog-ground");
        ctx.fill(veil);
        for (const { shape, fog } of lifting) {
          ctx.globalAlpha = fog;
          ctx.fill(shape);
        }
        ctx.restore();
      }

      const borders = new Path2D();
      geoPath(projection, pathContext(borders))(world.borders);
      ctx.strokeStyle = cssVar("--border-country");
      ctx.lineWidth = 0.5;
      ctx.stroke(borders);

      // Outline what has been guessed, so a heat colour never melts into the land.
      ctx.beginPath();
      world.countries.forEach((f) => fills.has(String(f.id)) && !veiled(String(f.id)) && path(f));
      ctx.strokeStyle = cssVar("--guess-edge");
      ctx.lineWidth = 1;
      ctx.stroke();

      if (lifting.length) {
        // A glow along the border of a country coming out of the mist, brightest halfway.
        ctx.save();
        ctx.strokeStyle = cssVar("--verdete");
        ctx.lineWidth = 2.5;
        for (const { shape, fog } of lifting) {
          ctx.globalAlpha = Math.sin(Math.PI * fog);
          ctx.stroke(shape);
        }
        ctx.restore();
      }

      const overlay = fogRef.current;
      if (overlay) {
        if (overlay.width !== canvas.width) overlay.width = canvas.width;
        if (overlay.height !== canvas.height) overlay.height = canvas.height;
        const fog = s.fog;
        fog.view = null;
        if (fogged) {
          // The mask: veiled countries solid, those being unveiled as thick as their mist.
          const mask = (fog.mask ??= document.createElement("canvas"));
          if (mask.width !== canvas.width) mask.width = canvas.width;
          if (mask.height !== canvas.height) mask.height = canvas.height;
          const m = mask.getContext("2d");
          if (m) {
            m.setTransform(dpr, 0, 0, dpr, 0, 0);
            m.clearRect(0, 0, width, height);
            m.fillStyle = "#000";
            m.fill(veil);
            for (const { shape, fog: thickness } of lifting) {
              m.globalAlpha = thickness;
              m.fill(shape);
            }
            m.globalAlpha = 1;
            // The mist parts along the borders, so every veiled country can still be told apart.
            m.globalCompositeOperation = "destination-out";
            m.lineWidth = BORDER_GAP;
            m.lineJoin = "round";
            m.stroke(borders);
            m.globalCompositeOperation = "source-over";
            // The noise layer spans the canvas with the globe's radius about FOG_RADIUS of its pixels.
            const scale = projection.scale();
            const [cx, cy] = projection.translate();
            const res = Math.min(1, FOG_RADIUS / scale);
            fog.toDevice = dpr / res;
            fog.view = {
              width: Math.ceil(width * res),
              height: Math.ceil(height * res),
              cx: cx * res,
              cy: cy * res,
              scale: scale * res,
              axes: rotationAxes(view),
            };
            fog.color = rgbOf(m, cssVar("--fog-cloud"));
          }
        }
        paintMist(fog, overlay, now);
      }

      // Tiny countries on the visible hemisphere: a filled dot, or a ring around the spot.
      const ringEdge = cssVar("--line-strong");
      dots.forEach(({ lnglat, color, numeric, hidden, ring }) => {
        if (hidden) return;
        const p = projection(lnglat);
        if (!p) return;
        if (!isVisible(lnglat, view)) return;
        if (!ring) {
          ctx.beginPath();
          ctx.arc(p[0], p[1], DOT_RADIUS, 0, Math.PI * 2);
          ctx.fillStyle = resolveColor(color);
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = cssVar("--ink");
          ctx.stroke();
          return;
        }
        // Undiscovered, it is an empty dashed ring; discovered, a tinted solid one, crossfading as the fog lifts.
        const fill = resolveColor(color);
        const veil = fogged ? fogOf(numeric) : 0;
        ctx.save();
        ctx.beginPath();
        ctx.arc(p[0], p[1], RING_RADIUS, 0, Math.PI * 2);
        if (veil < 1 && fill !== land) {
          ctx.globalAlpha = (1 - veil) * 0.3;
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.globalAlpha = 1 - veil;
          ctx.lineWidth = 2;
          ctx.strokeStyle = fill;
          ctx.stroke();
        } else if (veil < 1) {
          ctx.lineWidth = 1.25;
          ctx.strokeStyle = ringEdge;
          ctx.stroke();
        }
        if (veil > 0) {
          ctx.globalAlpha = veil;
          ctx.setLineDash([2.5, 2.5]);
          ctx.lineWidth = 1.25;
          ctx.strokeStyle = ringEdge;
          ctx.stroke();
        }
        ctx.restore();
        ctx.beginPath();
        ctx.arc(p[0], p[1], 1.5, 0, Math.PI * 2);
        ctx.fillStyle = cssVar("--ink");
        ctx.fill();
      });

      ctx.beginPath();
      path(sphere);
      ctx.strokeStyle = cssVar("--globe-rim");
      ctx.lineWidth = 1.25;
      ctx.stroke();

      const ink = cssVar("--ink");
      if (arrow && !s.flight && isVisible(arrow.from, view)) {
        // On a phone-sized globe a full arrow crowds the pins: draw it shorter and thinner.
        const small = Math.min(width, height) < SMALL_GLOBE;
        const length = small ? 24 : Math.min(46, Math.min(width, height) * 0.13);
        const stroke = small ? 0.7 : 1;
        drawArrow(ctx, projection, { ...arrow, color: resolveColor(arrow.color) }, ink, length, stroke);
      }

      placeBalloon(projection, view, width, height);

      if (pins?.length) {
        const colors = { ink, paper: cssVar("--panel") };
        pins.forEach((pin) => {
          // A pin appears when the balloon gets there.
          if (s.flight && samePoint(pin.lnglat, s.flight.to)) return;
          if (facing(pin.lnglat, view) < 0.02) return;
          const p = projection(pin.lnglat);
          if (!p) return;
          drawPin(ctx, p[0], p[1], { ...colors, fill: resolveColor(pin.color) });
        });
      }
    };

    drawRef.current = () => {
      cancelAnimationFrame(s.frame);
      s.frame = requestAnimationFrame(draw);
    };
    drawRef.current();

    const resize = new ResizeObserver(() => drawRef.current());
    resize.observe(canvas);
    const theme = new MutationObserver(() => drawRef.current());
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => drawRef.current();
    scheme.addEventListener("change", onScheme);
    return () => {
      resize.disconnect();
      theme.disconnect();
      scheme.removeEventListener("change", onScheme);
      cancelAnimationFrame(s.frame);
    };
  }, [world, fills, dots, discovered, pins, arrow, hasBalloon, horizon]);

  // Lift the fog off newly discovered countries, frame by frame until it is gone, once the map is there.
  useEffect(() => {
    if (!world || !unveil?.length || reducedMotion()) return;
    const s = state.current;
    const begin = performance.now() + UNVEIL_DELAY;
    for (const numeric of unveil) s.lifting.set(numeric, begin);
    const step = (now: number) => {
      for (const [numeric, start] of s.lifting) if (now - start >= UNVEIL_MS) s.lifting.delete(numeric);
      drawRef.current();
      if (s.lifting.size) s.unveilFrame = requestAnimationFrame(step);
    };
    cancelAnimationFrame(s.unveilFrame);
    s.unveilFrame = requestAnimationFrame(step);
  }, [unveil, world]);
  // The mist drifts on its own, a few frames a second, while the globe is on screen.
  useEffect(() => {
    const overlay = fogRef.current;
    if (!world || !discovered || !overlay || reducedMotion()) return;
    const fog = state.current.fog;
    const seen = new IntersectionObserver(([entry]) => {
      fog.visible = entry.isIntersecting;
    });
    seen.observe(overlay);
    let frame = 0;
    const tick = (now: number) => {
      if (fog.visible && now - fog.painted >= 1000 / FOG_FPS) paintMist(fog, overlay, now);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      seen.disconnect();
    };
  }, [world, discovered]);
  // A fog still lifting keeps going through prop changes, and stops only when the globe goes.
  useEffect(() => {
    const s = state.current;
    return () => cancelAnimationFrame(s.unveilFrame);
  }, []);

  // The balloon can change without a flight: redraw to place it.
  useEffect(() => {
    drawRef.current();
  }, [balloon]);

  // Turn towards the latest focus point, the balloon flying along.
  useEffect(() => {
    if (!focus) return;
    const s = state.current;
    const ride = latest.current.balloon;
    const from = fromRotation(s.rotation);
    const to = fromRotation([-focus.lnglat[0], -focus.lnglat[1], 0]);
    const zoomFrom = s.zoom;
    const zoomTo = focus.zoom === undefined ? s.zoom : Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, focus.zoom));
    const start = s.balloonAt ?? ([-s.rotation[0], -s.rotation[1]] as [number, number]);
    const altitudeFrom = s.altitude;
    const altitudeTo = ride?.altitude ?? altitudeFrom;
    // Every new focus is seen from the horizon again, if the globe has one.
    const tiltFrom = s.tilt;
    const tiltTarget = latest.current.horizon ? 1 : tiltFrom;
    const distance = geoDistance(start, focus.lnglat);
    const isNew = focus !== mountFocus;
    cancelAnimationFrame(s.animation);
    cancelAnimationFrame(s.tiltAnimation);
    balloonRef.current?.classList.remove("is-flying");

    const arrive = () => {
      s.flight = null;
      s.balloonAt = focus.lnglat;
      s.altitude = altitudeTo;
      balloonRef.current?.classList.remove("is-flying");
      drawRef.current();
      if (ride && isNew && !reducedMotion() && balloonRef.current && fxRef.current) {
        celebrate(balloonRef.current, fxRef.current, s.basket, ride);
      }
    };

    if (reducedMotion()) {
      s.rotation = toRotation(to);
      s.zoom = zoomTo;
      s.tilt = tiltTarget;
      arrive();
      return;
    }
    // A balloon takes its time over long trips; a bare globe just turns.
    const duration = ride ? 1100 + 700 * Math.min(1, distance / 1.6) : 900;
    const arc = ride ? 0.25 * Math.min(1, distance) : 0;
    const ease = ride ? easeInOut : easeOut;
    if (ride) {
      s.flight = { from: start, to: focus.lnglat, t: 0, altitude: altitudeTo };
      balloonRef.current?.classList.add("is-flying");
    }
    const begin = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - begin) / duration));
      const eased = ease(t);
      s.rotation = toRotation(slerp(from, to, eased));
      s.zoom = zoomFrom + (zoomTo - zoomFrom) * eased;
      s.tilt = tiltFrom + (tiltTarget - tiltFrom) * eased;
      if (s.flight) {
        s.flight.t = eased;
        s.altitude = altitudeFrom + (altitudeTo - altitudeFrom) * eased + Math.sin(Math.PI * t) * arc;
      }
      drawRef.current();
      if (t < 1) s.animation = requestAnimationFrame(step);
      else if (ride) arrive();
    };
    s.animation = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(s.animation);
      if (s.flight) {
        // Interrupted mid-air: stay where the balloon got to.
        s.balloonAt = geoInterpolate(s.flight.from, s.flight.to)(s.flight.t);
        s.flight = null;
      }
    };
  }, [focus, mountFocus]);

  // Pointer input: one pointer rotates, two pinch to zoom.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const s = state.current;
    const pointers = new Map<number, [number, number]>();
    /** The point grabbed and the view it was grabbed in; `at` is where the pointer last was. */
    let drag: { v0: Vec3; q0: Quaternion; view: Rotation; tilt: number; at: [number, number] } | null = null;
    let pinch: { distance: number; zoom: number } | null = null;
    let tap: { id: number; x: number; y: number; at: number } | null = null;

    const redraw = () => drawRef.current();
    const projectionNow = () => {
      const { width, height } = canvas.getBoundingClientRect();
      return projectionFor(width, height, s);
    };
    const local = (e: PointerEvent): [number, number] => {
      const rect = canvas.getBoundingClientRect();
      return [e.clientX - rect.left, e.clientY - rect.top];
    };
    /** The country under a point: pins and tiny-country dots first, then shapes. */
    const countryAt = (point: [number, number]): string | null => {
      const { world, dots, pins } = latest.current;
      const { projection, view } = projectionNow();
      for (const pin of pins ?? []) {
        const p = projection(pin.lnglat);
        if (!p || facing(pin.lnglat, view) < 0.02) continue;
        const onHead = Math.hypot(p[0] - point[0], p[1] - PIN_RISE - point[1]) <= PIN_HEAD + 5;
        if (onHead || Math.hypot(p[0] - point[0], p[1] - point[1]) <= 8) return pin.numeric;
      }
      const [cx, cy] = projection.translate();
      if (Math.hypot(point[0] - cx, point[1] - cy) > projection.scale()) return null;
      for (const dot of dots) {
        const p = projection(dot.lnglat);
        if (p && isVisible(dot.lnglat, view) && Math.hypot(p[0] - point[0], p[1] - point[1]) <= DOT_RADIUS + 6) {
          return dot.numeric;
        }
      }
      const lnglat = projection.invert?.(point);
      if (!lnglat || !world) return null;
      const hit = world.countries.find((f) => geoContains(f, lnglat));
      return hit?.id === undefined ? null : String(hit.id);
    };
    const startDrag = (point: [number, number]) => {
      const { projection, view } = projectionNow();
      const lnglat = projection.invert?.(point);
      drag = lnglat ? { v0: cartesian(lnglat), q0: fromRotation(view), view, tilt: s.tilt, at: point } : null;
    };

    const onDown = (e: PointerEvent) => {
      cancelAnimationFrame(s.animation);
      if (s.flight) {
        // Grabbing the globe mid-flight sets the balloon down where it was going.
        s.balloonAt = s.flight.to;
        s.altitude = s.flight.altitude;
        s.flight = null;
        balloonRef.current?.classList.remove("is-flying");
        drawRef.current();
      }
      // Caught halfway to the horizon: finish getting there, unless this turns into a drag.
      if (latest.current.horizon && s.tilt > 0 && s.tilt < 1) tiltTo(s, 1, redraw);
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, local(e));
      if (pointers.size === 1) {
        startDrag(local(e));
        tap = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now() };
      }
      if (pointers.size === 2) {
        tap = null;
        const [a, b] = [...pointers.values()];
        pinch = { distance: Math.hypot(a[0] - b[0], a[1] - b[1]), zoom: s.zoom };
        drag = null;
      }
    };
    const onMove = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, local(e));
      if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > TAP_SLOP) {
        tap = null;
        setPicked(null);
        // Dragging leaves the horizon for the full globe.
        if (pointers.size === 1 && s.tilt > 0) tiltTo(s, 0, redraw);
      }
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const distance = Math.hypot(a[0] - b[0], a[1] - b[1]);
        s.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (pinch.zoom * distance) / pinch.distance));
        drawRef.current();
        return;
      }
      if (!drag) return;
      const point = local(e);
      // The view is still easing off the horizon: grab again where the pointer was, in the view as it is now.
      if (drag.tilt !== s.tilt) startDrag(drag.at);
      if (!drag) return;
      const { width, height } = canvas.getBoundingClientRect();
      const f = frame(width, height, s.zoom, s.tilt);
      const lnglat = geoOrthographic().scale(f.radius).translate(f.centre).rotate(drag.view).invert?.(point);
      if (!lnglat) return;
      s.rotation = unlean(multiply(drag.q0, delta(drag.v0, cartesian(lnglat))), f.lean);
      drag.at = point;
      drawRef.current();
    };
    const onUp = (e: PointerEvent) => {
      if (e.type === "pointerup" && tap?.id === e.pointerId && performance.now() - tap.at < TAP_MAX_MS) {
        const point = local(e);
        const numeric = countryAt(point);
        const name = numeric ? latest.current.nameOf(numeric) : null;
        setPicked(name ? { name, x: point[0], y: point[1] } : null);
        if (numeric) latest.current.onPick?.(numeric);
      }
      tap = null;
      pointers.delete(e.pointerId);
      pinch = null;
      drag = null;
      if (pointers.size === 1) startDrag([...pointers.values()][0]);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      s.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, s.zoom * Math.exp(-e.deltaY * 0.002)));
      drawRef.current();
    };

    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
    };
  }, []);

  function zoomBy(factor: number) {
    const s = state.current;
    s.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, s.zoom * factor));
    drawRef.current();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const s = state.current;
    const step = KEY_STEP / s.zoom;
    const [l, p, g] = s.rotation;
    const moves: Record<string, Rotation> = {
      ArrowLeft: [l + step, p, g],
      ArrowRight: [l - step, p, g],
      ArrowUp: [l, Math.max(-90, p - step), g],
      ArrowDown: [l, Math.min(90, p + step), g],
    };
    if (moves[e.key]) {
      s.rotation = moves[e.key];
      // Steering by hand leaves the horizon, as a drag does.
      tiltTo(s, 0, () => drawRef.current());
      drawRef.current();
    } else if (e.key === "+" || e.key === "=") zoomBy(1.4);
    else if (e.key === "-" || e.key === "_") zoomBy(1 / 1.4);
    else return;
    e.preventDefault();
  }

  return (
    <div
      className={`${GLOBE} ${horizon ? HORIZON_GLOBE : ""}`}
      style={
        horizon && balloon
          ? ({ "--warmth": String(1 - Math.min(1, Math.max(0, balloon.altitude))) } as React.CSSProperties)
          : undefined
      }
    >
      {horizon && (
        <div className={SKY} aria-hidden="true">
          {CLOUDS.map((c) => (
            <i
              key={c.top}
              className={CLOUD}
              style={
                {
                  width: c.width,
                  top: c.top,
                  animationDuration: `${c.seconds}s`,
                  animationDelay: `${c.delay}s`,
                  "--rest": c.rest,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}
      <canvas
        ref={canvasRef}
        className={`${CANVAS} ${horizon ? "rounded-3xl" : "rounded-full"}`}
        role="img"
        aria-label={label}
        tabIndex={0}
        onKeyDown={onKeyDown}
      />
      {discovered && <canvas ref={fogRef} className={FOG} aria-hidden="true" />}
      {picked && (
        <span className={LABEL} style={{ left: picked.x, top: picked.y }} aria-hidden="true">
          {picked.name}
        </span>
      )}
      <span className="sr-only" aria-live="polite">
        {picked?.name ?? ""}
      </span>
      {balloon && (
        <>
          <div ref={fxRef} className={FX} aria-hidden="true" />
          <div className={BALLOON_FRAME} aria-hidden="true">
            <div ref={balloonRef} className={BALLOON}>
              <div className={BALLOON_BOB}>
                <svg viewBox="0 0 100 140" width="100%" height="100%">
                  <defs>
                    <radialGradient id={shadeId} cx="35%" cy="30%" r="75%">
                      <stop offset="0" stopColor="#fff" stopOpacity=".45" />
                      <stop offset=".55" stopColor="#fff" stopOpacity="0" />
                      <stop offset="1" stopColor="#000" stopOpacity=".28" />
                    </radialGradient>
                    <clipPath id={envelopeId}>
                      <path d={ENVELOPE} />
                    </clipPath>
                  </defs>
                  <g clipPath={`url(#${envelopeId})`}>
                    <rect width="100" height="104" fill="#1f6f5c" />
                    <path d="M50 2C40 30 40 70 45 102H55C60 70 60 30 50 2Z" fill="#eef1ec" />
                    <path
                      d="M50 2C22 18 14 62 30 102H36C26 64 32 26 50 2ZM50 2C78 18 86 62 70 102H64C74 64 68 26 50 2Z"
                      fill="#e6d6a8"
                    />
                    <path d="M0 58Q50 70 100 58V64Q50 76 0 64Z" fill="#a8743a" />
                    <rect width="100" height="104" fill={`url(#${shadeId})`} />
                  </g>
                  <path d={ENVELOPE} fill="none" stroke="#16302b" strokeWidth="2" />
                  <path d="M40 100H60L57 108H43Z" fill="#a8743a" stroke="#16302b" strokeWidth="1.5" />
                  <path d="M43 108L41 122M57 108L59 122M50 108V114" stroke="#16302b" strokeWidth="1.3" />
                  <ellipse className={BALLOON_FLAME} cx="50" cy="114" rx="3.5" ry="6" style={{ fill: balloon.flame }} />
                  <path className={BALLOON_SCARF} d="M46 118L36 115L38 120Z" fill="#a3163a" />
                  <circle cx="50" cy="118" r="4.2" fill="#e6c49a" stroke="#16302b" strokeWidth="1.2" />
                  <path d="M45.6 116.5Q50 111 54.4 116.5Z" fill="#16302b" />
                  <rect x="39" y="121" width="22" height="15" rx="2.5" fill="#8a5a2b" stroke="#16302b" strokeWidth="1.5" />
                  <path
                    d="M39 126H61M39 131H61M45 121V136M50 121V136M55 121V136"
                    stroke="#16302b"
                    strokeWidth=".7"
                    opacity=".55"
                  />
                </svg>
              </div>
            </div>
          </div>
        </>
      )}
      <div className={`absolute flex flex-col gap-1.5 ${horizon ? "top-2 right-2" : "right-0 bottom-0"}`}>
        <button type="button" className={ZOOM_BUTTON} onClick={() => zoomBy(1.6)} aria-label={zoomInLabel}>
          +
        </button>
        <button type="button" className={ZOOM_BUTTON} onClick={() => zoomBy(1 / 1.6)} aria-label={zoomOutLabel}>
          −
        </button>
      </div>
    </div>
  );
}
