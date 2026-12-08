"use client";

import { geoContains, geoGraticule10, geoOrthographic, geoPath, type GeoPermissibleObjects } from "d3-geo";
import { useEffect, useRef, useState } from "react";
import { feature, mesh } from "topojson-client";
import type { Feature, Geometry, MultiLineString } from "geojson";
import type { Topology } from "topojson-specification";
import { cartesian, delta, fromRotation, multiply, slerp, toRotation, type Rotation } from "./versor";

export type GlobeDot = { lnglat: [number, number]; color: string; /** ISO numeric, for tap-to-name. */ numeric: string };

type Props = {
  /** Fill colour by ISO numeric id (world-atlas ids). */
  fills: ReadonlyMap<string, string>;
  /** Markers for countries too small to see, drawn with a minimum radius. */
  dots: readonly GlobeDot[];
  /** Where to turn (and optionally zoom) to; a new object turns again. */
  focus: { lnglat: [number, number]; zoom?: number } | null;
  label: string;
  /** Country name by ISO numeric id, shown when the player taps it; null to say nothing. */
  nameOf: (numeric: string) => string | null;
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

/** Whether a point is on the hemisphere facing the viewer. */
function isVisible(lnglat: [number, number], [l, p]: Rotation): boolean {
  const v = cartesian(lnglat);
  const centre = cartesian([-l, -p]);
  return v[0] * centre[0] + v[1] * centre[1] + v[2] * centre[2] > 0;
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * An orthographic globe on a canvas. Drag rotates it with quaternions,
 * wheel or pinch zooms, and the arrow and +/- keys do both from a keyboard.
 */
export default function Globe({ fills, dots, focus, label, nameOf, zoomInLabel, zoomOutLabel }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [world, setWorld] = useState<World | null>(null);
  const state = useRef({ rotation: [20, -15, 0] as Rotation, zoom: 1, frame: 0, animation: 0 });
  const drawRef = useRef<() => void>(() => {});
  const [picked, setPicked] = useState<{ name: string; x: number; y: number } | null>(null);
  // Read by the pointer handlers, which are attached once.
  const latest = useRef({ world, dots, nameOf });
  useEffect(() => {
    latest.current = { world, dots, nameOf };
  });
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

    const draw = () => {
      const { width, height } = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr);
      if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const radius = (Math.min(width, height) / 2 - 6) * state.current.zoom;
      const projection = geoOrthographic()
        .scale(radius)
        .translate([width / 2, height / 2])
        .rotate(state.current.rotation)
        .precision(0.4);
      const path = geoPath(projection, ctx);
      const sphere = { type: "Sphere" } as GeoPermissibleObjects;

      ctx.beginPath();
      path(sphere);
      ctx.fillStyle = cssVar("--ocean");
      ctx.fill();

      ctx.beginPath();
      path(graticule);
      ctx.strokeStyle = cssVar("--graticule");
      ctx.lineWidth = 0.6;
      ctx.stroke();

      ctx.beginPath();
      world.countries.forEach((f) => path(f));
      ctx.fillStyle = cssVar("--land");
      ctx.fill();

      world.countries.forEach((f) => {
        const color = fills.get(String(f.id));
        if (!color) return;
        ctx.beginPath();
        path(f);
        ctx.fillStyle = resolveColor(color);
        ctx.fill();
      });

      ctx.beginPath();
      path(world.borders);
      ctx.strokeStyle = cssVar("--border-country");
      ctx.lineWidth = 0.5;
      ctx.stroke();

      // Outline what has been guessed, so a heat colour never melts into the land.
      ctx.beginPath();
      world.countries.forEach((f) => fills.has(String(f.id)) && path(f));
      ctx.strokeStyle = cssVar("--guess-edge");
      ctx.lineWidth = 1;
      ctx.stroke();

      // Tiny countries: a dot on the visible hemisphere, with a ring to stand out.
      dots.forEach(({ lnglat, color }) => {
        const p = projection(lnglat);
        if (!p) return;
        if (!isVisible(lnglat, state.current.rotation)) return;
        ctx.beginPath();
        ctx.arc(p[0], p[1], DOT_RADIUS, 0, Math.PI * 2);
        ctx.fillStyle = resolveColor(color);
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = cssVar("--ink");
        ctx.stroke();
      });

      ctx.beginPath();
      path(sphere);
      ctx.strokeStyle = cssVar("--globe-rim");
      ctx.lineWidth = 1.25;
      ctx.stroke();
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
  }, [world, fills, dots]);

  // Turn towards the latest focus point.
  useEffect(() => {
    if (!focus) return;
    const s = state.current;
    const from = fromRotation(s.rotation);
    const to = fromRotation([-focus.lnglat[0], -focus.lnglat[1], 0]);
    const zoomFrom = s.zoom;
    const zoomTo = focus.zoom === undefined ? s.zoom : Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, focus.zoom));
    cancelAnimationFrame(s.animation);
    if (reducedMotion()) {
      s.rotation = toRotation(to);
      s.zoom = zoomTo;
      drawRef.current();
      return;
    }
    const start = performance.now();
    const duration = 900;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      s.rotation = toRotation(slerp(from, to, eased));
      s.zoom = zoomFrom + (zoomTo - zoomFrom) * eased;
      drawRef.current();
      if (t < 1) s.animation = requestAnimationFrame(step);
    };
    s.animation = requestAnimationFrame(step);
    return () => cancelAnimationFrame(s.animation);
  }, [focus]);

  // Pointer input: one pointer rotates, two pinch to zoom.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const s = state.current;
    const pointers = new Map<number, [number, number]>();
    let drag: { v0: ReturnType<typeof cartesian>; q0: ReturnType<typeof fromRotation>; r0: Rotation } | null = null;
    let pinch: { distance: number; zoom: number } | null = null;
    let tap: { id: number; x: number; y: number; at: number } | null = null;

    const projectionAt = (rotation: Rotation) => {
      const { width, height } = canvas.getBoundingClientRect();
      return geoOrthographic()
        .scale((Math.min(width, height) / 2 - 6) * s.zoom)
        .translate([width / 2, height / 2])
        .rotate(rotation);
    };
    const local = (e: PointerEvent): [number, number] => {
      const rect = canvas.getBoundingClientRect();
      return [e.clientX - rect.left, e.clientY - rect.top];
    };
    /** The country under a point: tiny-country dots first, then shapes. */
    const countryAt = (point: [number, number]): string | null => {
      const { world, dots } = latest.current;
      const projection = projectionAt(s.rotation);
      const [cx, cy] = projection.translate();
      if (Math.hypot(point[0] - cx, point[1] - cy) > projection.scale()) return null;
      for (const dot of dots) {
        const p = projection(dot.lnglat);
        if (p && isVisible(dot.lnglat, s.rotation) && Math.hypot(p[0] - point[0], p[1] - point[1]) <= DOT_RADIUS + 6) {
          return dot.numeric;
        }
      }
      const lnglat = projection.invert?.(point);
      if (!lnglat || !world) return null;
      const hit = world.countries.find((f) => geoContains(f, lnglat));
      return hit?.id === undefined ? null : String(hit.id);
    };
    const startDrag = (point: [number, number]) => {
      const lnglat = projectionAt(s.rotation).invert?.(point);
      drag = lnglat ? { v0: cartesian(lnglat), q0: fromRotation(s.rotation), r0: [...s.rotation] } : null;
    };

    const onDown = (e: PointerEvent) => {
      cancelAnimationFrame(s.animation);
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
      }
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const distance = Math.hypot(a[0] - b[0], a[1] - b[1]);
        s.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (pinch.zoom * distance) / pinch.distance));
        drawRef.current();
        return;
      }
      if (!drag) return;
      const lnglat = projectionAt(drag.r0).invert?.(local(e));
      if (!lnglat) return;
      s.rotation = toRotation(multiply(drag.q0, delta(drag.v0, cartesian(lnglat))));
      drawRef.current();
    };
    const onUp = (e: PointerEvent) => {
      if (e.type === "pointerup" && tap?.id === e.pointerId && performance.now() - tap.at < TAP_MAX_MS) {
        const point = local(e);
        const numeric = countryAt(point);
        const name = numeric ? latest.current.nameOf(numeric) : null;
        setPicked(name ? { name, x: point[0], y: point[1] } : null);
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
      drawRef.current();
    } else if (e.key === "+" || e.key === "=") zoomBy(1.4);
    else if (e.key === "-" || e.key === "_") zoomBy(1 / 1.4);
    else return;
    e.preventDefault();
  }

  return (
    <div className="globe">
      <canvas
        ref={canvasRef}
        className="globe-canvas"
        role="img"
        aria-label={label}
        tabIndex={0}
        onKeyDown={onKeyDown}
      />
      {picked && (
        <span className="globe-label" style={{ left: picked.x, top: picked.y }} aria-hidden="true">
          {picked.name}
        </span>
      )}
      <span className="sr-only" aria-live="polite">
        {picked?.name ?? ""}
      </span>
      <div className="globe-zoom">
        <button type="button" onClick={() => zoomBy(1.6)} aria-label={zoomInLabel}>
          +
        </button>
        <button type="button" onClick={() => zoomBy(1 / 1.6)} aria-label={zoomOutLabel}>
          −
        </button>
      </div>
    </div>
  );
}
