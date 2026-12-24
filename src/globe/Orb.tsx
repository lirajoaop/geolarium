"use client";

import { geoGraticule } from "d3-geo";
import { useEffect, useRef } from "react";
import { span, toLine, toRings, trace, type Line } from "./spin";
import { loadWorld } from "./world";

const NONE: ReadonlySet<string> = new Set();
/** Degrees the globe turns per second, and the least time between two drawings, in ms: about 20 a second. */
const SPIN = 5;
const FRAME_MS = 46;
/** Islands smaller than this, in globe radii, are left out: a speck here, and most of the shapes to draw. */
const SPECK = 0.01;
/** Where the globe starts: the Atlantic, with the Americas and Africa in view. */
const START = 45;
const TILT = -10;
const GRID = geoGraticule().step([20, 20])().coordinates.map(toLine);
const COLOURS = ["land", "known", "learning", "line"] as const;

/**
 * A globe that turns by itself, as scenery: known countries in green, the ones
 * being learned in yellow. It rests while out of view and under reduced motion.
 */
export function Orb({
  className = "",
  known = NONE,
  learning = NONE,
  horizon = false,
}: {
  className?: string;
  /** ISO numeric ids. */
  known?: ReadonlySet<string>;
  learning?: ReadonlySet<string>;
  /** Larger than the screen: only what is above the bottom edge is drawn. */
  horizon?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const colours = useRef({ known, learning });
  const redraw = useRef(() => {});

  useEffect(() => {
    colours.current = { known, learning };
    redraw.current();
  }, [known, learning]);

  useEffect(() => {
    const el = canvas.current;
    const box = el?.parentElement;
    const ctx = el?.getContext("2d");
    if (!el || !box || !ctx) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let countries: { id: string; rings: Line[] }[] | null = null;
    let palette: Record<(typeof COLOURS)[number], string> | null = null;
    let size = 0;
    let turn = START;
    let inView = true;
    let last = 0;
    let request = 0;

    function readPalette() {
      const style = getComputedStyle(el!);
      palette = Object.fromEntries(COLOURS.map((name) => [name, style.getPropertyValue(`--orb-${name}`).trim()])) as typeof palette;
    }

    function draw() {
      if (!ctx || !countries || !size) return;
      if (!palette) readPalette();
      const r = size / 2;
      ctx.clearRect(0, 0, size, size);
      ctx.beginPath();
      trace(ctx, GRID, r, turn, TILT, false);
      ctx.strokeStyle = "rgb(255 255 255 / 0.13)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.strokeStyle = palette!.line;
      ctx.lineWidth = 0.8;
      ctx.lineJoin = "round";
      const { known, learning } = colours.current;
      for (const group of ["land", "learning", "known"] as const) {
        ctx.beginPath();
        for (const { id, rings } of countries) {
          if (group === (known.has(id) ? "known" : learning.has(id) ? "learning" : "land")) trace(ctx, rings, r, turn, TILT, true);
        }
        ctx.fillStyle = palette![group];
        ctx.fill();
        ctx.stroke();
      }
    }

    function tick(now: number) {
      request = requestAnimationFrame(tick);
      if (now - last < FRAME_MS) return;
      turn = (turn + (SPIN * Math.min(100, now - last)) / 1000) % 360;
      last = now;
      draw();
    }

    function run() {
      cancelAnimationFrame(request);
      if (still.matches) draw();
      else if (inView) request = requestAnimationFrame(tick);
    }

    function fit() {
      if (!el || !box || !ctx) return;
      const { width, top } = box.getBoundingClientRect();
      const height = horizon ? Math.min(width, Math.max(0, window.innerHeight - top)) : width;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      size = width;
      el.width = width * ratio;
      el.height = height * ratio;
      el.style.height = `${height}px`;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw();
    }
    const resize = new ResizeObserver(fit);
    const view = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      run();
    });
    // The colours follow the theme even while the globe rests.
    const repaint = () => {
      palette = null;
      draw();
    };
    const theme = new MutationObserver(repaint);
    const dark = matchMedia("(prefers-color-scheme: dark)");
    resize.observe(box);
    // The box follows the width alone, and the horizon also depends on the height.
    if (horizon) window.addEventListener("resize", fit);
    view.observe(box);
    theme.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    dark.addEventListener("change", repaint);
    still.addEventListener("change", run);
    redraw.current = draw;
    loadWorld().then((loaded) => {
      countries = loaded.coarse.countries.map(({ id, geometry }) => ({ id: String(id), rings: toRings(geometry).filter((ring) => span(ring) > SPECK) }));
      draw();
    });
    return () => {
      countries = null;
      cancelAnimationFrame(request);
      resize.disconnect();
      window.removeEventListener("resize", fit);
      view.disconnect();
      theme.disconnect();
      dark.removeEventListener("change", repaint);
      still.removeEventListener("change", run);
    };
  }, [horizon]);

  return (
    <div
      aria-hidden="true"
      className={`relative aspect-square overflow-hidden rounded-full bg-[radial-gradient(circle_at_32%_30%,var(--orb-sea),var(--orb-deep)_72%)] shadow-[0_0_4.5rem_0.75rem_var(--orb-halo)] ${className}`}
    >
      <canvas ref={canvas} className="block w-full" />
      <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_30%_25%,rgb(255_255_255/0.28),transparent_42%,var(--orb-shade)_100%)]" />
    </div>
  );
}
