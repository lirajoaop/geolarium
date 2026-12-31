import { clamp, dot, lerp, type Mat4, type Vec3 } from "./matrix";
import { directionOf, RAD, type Place } from "./places";

/** Where the globe can be drawn, in CSS pixels of the screen. */
export type Area = { left: number; right: number; top: number; bottom: number };

/** How the globe of the climb stands: what the player and the game turn, tick by tick. */
export type GlobeView = ReturnType<typeof createGlobeView>;

const MAX_LAT = 80;
const ZOOM = [1, 4] as const;
/** How much the globe rises when all of it shows: the right answers go up only after it. */
const RISE_FROM = 0.75;
const KEY_STEP = 10;
/** A press that moves less than this, in CSS pixels, is a tap. */
const TAP_SLOP = 6;
/** A finger that stops for this long before letting go doesn't throw the globe. */
const HOLD_MS = 90;

const wrap = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180;
/** Share of the way covered in `dt` seconds, at a speed; all of it when nothing should move. */
const ease = (dt: number, speed: number, calm: boolean) => (calm ? 1 : 1 - Math.exp(-dt * speed));

export function createGlobeView(stage: HTMLElement, { calm, onTap }: { calm: boolean; onTap: (x: number, y: number) => void }) {
  let on = false;
  let show = 0;
  let grown = 0;
  let lat = 0;
  let lng = 0;
  let zoom = 1;
  let zoomTo = 1;
  let goingTo: { lat: number; lng: number } | null = null;
  let spin = { lat: 0, lng: 0 };
  let steered = false;
  let centre: [number, number] = [0, 0];
  let radius = 1;
  const pointers = new Map<number, [number, number]>();
  let drag: { moved: number; at: number } | null = null;

  function rotation(): Mat4 {
    const [a, b] = [lng * RAD, lat * RAD];
    const [s, c, S, C] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b)];
    return new Float32Array([c, 0, -s, 0, -S * s, C, -S * c, 0, C * s, S, C * c, 0, 0, 0, 0, 1]);
  }

  const zoomBy = (factor: number) => {
    zoomTo = clamp(zoomTo * factor, ...ZOOM);
  };

  function stop() {
    goingTo = null;
    spin = { lat: 0, lng: 0 };
  }

  function turnBy(dLat: number, dLng: number) {
    lat = clamp(lat + dLat, -MAX_LAT, MAX_LAT);
    lng += dLng;
  }

  function onPointerDown(e: PointerEvent) {
    if (!on || e.target !== stage) return;
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    steered = true;
    stop();
    drag = { moved: 0, at: performance.now() };
  }

  function onPointerMove(e: PointerEvent) {
    const from = pointers.get(e.pointerId);
    if (!from || !on || !drag) return;
    const to: [number, number] = [e.clientX, e.clientY];
    if (pointers.size === 2) {
      const [, other] = [...pointers].find(([id]) => id !== e.pointerId)!;
      const spread = (p: [number, number]) => Math.hypot(p[0] - other[0], p[1] - other[1]);
      zoom = zoomTo = clamp((zoomTo * spread(to)) / Math.max(20, spread(from)), ...ZOOM);
      drag.moved = Infinity;
    } else {
      const now = performance.now();
      const perPixel = 1 / radius / RAD;
      const dLng = (-(to[0] - from[0]) * perPixel) / Math.max(0.35, Math.cos(lat * RAD));
      const dLat = (to[1] - from[1]) * perPixel;
      const seconds = Math.max(8, now - drag.at) / 1000;
      turnBy(dLat, dLng);
      spin = { lat: lerp(spin.lat, dLat / seconds, 0.4), lng: lerp(spin.lng, dLng / seconds, 0.4) };
      drag.moved += Math.hypot(to[0] - from[0], to[1] - from[1]);
      drag.at = now;
    }
    pointers.set(e.pointerId, to);
  }

  function onPointerEnd(e: PointerEvent) {
    if (!pointers.delete(e.pointerId) || pointers.size || !drag) return;
    const { moved, at } = drag;
    drag = null;
    if (moved < TAP_SLOP && e.type === "pointerup") {
      stop();
      onTap(e.clientX, e.clientY);
    } else if (calm || performance.now() - at > HOLD_MS) stop();
  }

  function onWheel(e: WheelEvent) {
    if (!on) return;
    e.preventDefault();
    zoomBy(Math.exp(-e.deltaY * 0.002));
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!on || e.target !== stage) return;
    const step = KEY_STEP / zoom;
    const turns: Record<string, [number, number]> = { ArrowLeft: [0, -step], ArrowRight: [0, step], ArrowUp: [step, 0], ArrowDown: [-step, 0] };
    if (turns[e.key]) {
      stop();
      steered = true;
      turnBy(...turns[e.key]);
    } else if (e.key === "+" || e.key === "=") zoomBy(1.4);
    else if (e.key === "-" || e.key === "_") zoomBy(1 / 1.4);
    else return;
    e.preventDefault();
  }

  stage.addEventListener("pointerdown", onPointerDown);
  stage.addEventListener("pointermove", onPointerMove);
  stage.addEventListener("pointerup", onPointerEnd);
  stage.addEventListener("pointercancel", onPointerEnd);
  stage.addEventListener("wheel", onWheel, { passive: false });
  stage.addEventListener("keydown", onKeyDown);

  return {
    /** Brings the globe in, turning to a country from halfway around the world. */
    open(place: Place) {
      on = true;
      steered = false;
      grown = 0;
      zoom = 1;
      zoomTo = place.zoom;
      lat = clamp(place.lat * 0.3, -30, 30);
      lng = place.lng - 150;
      this.goTo(place);
    },
    close() {
      on = false;
      pointers.clear();
      drag = null;
    },
    goTo(place: Pick<Place, "lat" | "lng">, closer?: number) {
      stop();
      if (closer !== undefined) zoomTo = closer;
      if (calm) {
        lat = clamp(place.lat, -MAX_LAT, MAX_LAT);
        lng = place.lng;
      } else goingTo = place;
    },
    zoomBy,
    /** The closest it is asked to be. */
    get zoomTo() {
      return zoomTo;
    },
    get isOpen() {
      return on;
    },
    /** Part of the globe that is in, from 0 to 1. */
    get show() {
      return show;
    },
    /** How far the right answers have risen, a bit over 1 at the end. */
    get grown() {
      return grown;
    },
    get centre() {
      return centre;
    },
    get radius() {
      return radius;
    },
    /** The player turned it since it opened, so the game leaves it where it is. */
    get steered() {
      return steered;
    },
    rotation,
    /** The direction that faces the player. */
    facing: (): Vec3 => directionOf(lat, lng),

    tick(dt: number, area: Area, screenHeight: number) {
      show += ((on ? 1 : 0) - show) * ease(dt, 4.2, calm);
      if (!on && show < 0.004) show = 0;
      const rise = !on ? 0 : show > RISE_FROM ? 1.02 : grown;
      grown += (rise - grown) * ease(dt, 1.7, calm);
      zoom += (zoomTo - zoom) * ease(dt, 8, calm);
      if (goingTo) {
        const k = 1 - Math.exp(-dt * 2.6);
        const [dLat, dLng] = [clamp(goingTo.lat, -MAX_LAT, MAX_LAT) - lat, wrap(goingTo.lng - lng)];
        lat += dLat * k;
        lng += dLng * k;
        if (Math.abs(dLat) + Math.abs(dLng) < 0.05) goingTo = null;
      } else if (!drag) {
        turnBy(spin.lat * dt, spin.lng * dt);
        const slow = Math.exp(-dt * 3);
        spin = { lat: spin.lat * slow, lng: spin.lng * slow };
      }
      const [width, height] = [area.right - area.left, area.bottom - area.top];
      radius = Math.max(1, Math.min(width * 0.44, height * 0.45)) * zoom * (0.55 + 0.45 * show);
      // It comes up from below the screen.
      centre = [area.left + width / 2, area.top + height / 2 + (1 - show) * screenHeight * 0.5];
    },

    /** Where a spot is on the screen, `lift` radii above the ground, and how much it faces the player (0 at the edge). */
    locate(place: Place, lift = 0): { x: number; y: number; facing: number } {
      const d = directionOf(place.lat, place.lng);
      const m = rotation();
      const along = (axis: number) => dot(d, [m[axis * 4], m[axis * 4 + 1], m[axis * 4 + 2]]);
      const reach = radius * (1 + lift);
      return { x: centre[0] + along(0) * reach, y: centre[1] - along(1) * reach, facing: along(2) };
    },

    /** The spot of the globe under a point of the screen, or null outside it. */
    spotAt(px: number, py: number): { lat: number; lng: number } | null {
      const [x, y] = [(px - centre[0]) / radius, (centre[1] - py) / radius];
      const rest = 1 - x * x - y * y;
      if (rest < 0) return null;
      const z = Math.sqrt(rest);
      const m = rotation();
      const d = [0, 1, 2].map((i) => x * m[i] + y * m[4 + i] + z * m[8 + i]);
      return { lat: Math.asin(clamp(d[1], -1, 1)) / RAD, lng: Math.atan2(d[0], d[2]) / RAD };
    },

    dispose() {
      stage.removeEventListener("pointerdown", onPointerDown);
      stage.removeEventListener("pointermove", onPointerMove);
      stage.removeEventListener("pointerup", onPointerEnd);
      stage.removeEventListener("pointercancel", onPointerEnd);
      stage.removeEventListener("wheel", onWheel);
      stage.removeEventListener("keydown", onKeyDown);
    },
  };
}
