"use client";

import { geoGraticule, geoOrthographic, geoPath } from "d3-geo";
import { useEffect, useRef } from "react";
import { loadWorld, type World } from "./world";

const NONE: ReadonlySet<string> = new Set();
/** Degrees the globe turns per second, and the time between two drawings, in ms. */
const SPIN = 5;
const FRAME_MS = 33;
/** Where the globe starts: the Atlantic, with the Americas and Africa in view. */
const START = 45;
const TILT = -10;
const GRID = geoGraticule().step([20, 20])();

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
    const projection = geoOrthographic().clipAngle(90).precision(0.7);
    const path = geoPath(projection, ctx);
    let world: World | null = null;
    let size = 0;
    let turn = START;
    let inView = true;
    let last = 0;
    let request = 0;

    function draw() {
      if (!el || !ctx || !world || !size) return;
      const style = getComputedStyle(el);
      const colour = (name: string) => style.getPropertyValue(`--orb-${name}`).trim();
      const r = size / 2;
      ctx.clearRect(0, 0, size, size);
      projection.translate([r, r]).scale(r).rotate([turn, TILT]);
      ctx.beginPath();
      path(GRID);
      ctx.strokeStyle = "rgb(255 255 255 / 0.13)";
      ctx.lineWidth = 1;
      ctx.stroke();
      const groups = { land: new Path2D(), known: new Path2D(), learning: new Path2D() };
      for (const country of world.coarse.countries) {
        const id = String(country.id);
        const group = colours.current.known.has(id) ? "known" : colours.current.learning.has(id) ? "learning" : "land";
        const shape = geoPath(projection)(country);
        if (shape) groups[group].addPath(new Path2D(shape));
      }
      ctx.strokeStyle = colour("line");
      ctx.lineWidth = 0.8;
      ctx.lineJoin = "round";
      for (const [name, shapes] of Object.entries(groups)) {
        ctx.fillStyle = colour(name);
        ctx.fill(shapes);
        ctx.stroke(shapes);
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

    const resize = new ResizeObserver(() => {
      const { width, top } = box.getBoundingClientRect();
      const height = horizon ? Math.min(width, Math.max(0, window.innerHeight - top)) : width;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      size = width;
      el.width = width * ratio;
      el.height = height * ratio;
      el.style.height = `${height}px`;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw();
    });
    const view = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      run();
    });
    // The colours follow the theme even while the globe rests.
    const theme = new MutationObserver(draw);
    resize.observe(box);
    view.observe(box);
    theme.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    still.addEventListener("change", run);
    redraw.current = draw;
    loadWorld().then((loaded) => {
      world = loaded;
      draw();
    });
    return () => {
      world = null;
      cancelAnimationFrame(request);
      resize.disconnect();
      view.disconnect();
      theme.disconnect();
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
