/**
 * The horizon camera: the globe sunk low in the frame as a curved horizon,
 * with the point in focus standing on it and the sky above for a balloon.
 * A tilt of 0 is the plain full-globe view, 1 the horizon; anything between
 * eases from one to the other.
 */
import { fromRotation, multiply, toRotation, type Quaternion, type Rotation } from "./versor";

/** Where the point in focus stands at full tilt, as a share of the height from the top. */
export const GROUND = 0.8;
/** How much larger the globe is drawn at full tilt. */
export const HORIZON_SCALE = 1.24;
/** How far the curve of the horizon rises above the ground, as a share of the height. */
const HORIZON_RISE = 0.34;
const MIN_LEAN = 0.22;
const MAX_LEAN = 0.88;
/** Gap kept between the globe's rim and the frame in the full-globe view, in CSS pixels. */
export const RIM_GAP = 6;

export type Frame = {
  radius: number;
  /** Centre of the globe on screen. */
  centre: [number, number];
  /** How far the view is tipped forwards, in degrees, so the focus sits on the ground. */
  lean: number;
  /** Where the point in focus lands on screen. */
  ground: [number, number];
};

/** Size and place the globe in a width × height frame for a zoom and a tilt. */
export function frame(width: number, height: number, zoom: number, tilt: number): Frame {
  const k = Math.min(1, Math.max(0, tilt));
  const radius = (Math.min(width, height) / 2 - RIM_GAP) * zoom * (1 + (HORIZON_SCALE - 1) * k);
  const s = k && Math.min(MAX_LEAN, Math.max(MIN_LEAN, 1 - (HORIZON_RISE * height) / radius)) * k;
  const groundY = height / 2 + (height * GROUND - height / 2) * k;
  return {
    radius,
    centre: [width / 2, groundY + radius * s],
    lean: (Math.asin(s) * 180) / Math.PI,
    ground: [width / 2, groundY],
  };
}

/** The rotation a projection draws with: the globe's own, tipped forwards about the screen's horizontal axis. */
export function lean(rotation: Rotation, degrees: number): Rotation {
  if (!degrees) return rotation;
  return toRotation(multiply(fromRotation([0, degrees, 0]), fromRotation(rotation)));
}

/** The globe's own rotation behind a tipped one: the inverse of `lean`. */
export function unlean(view: Quaternion, degrees: number): Rotation {
  return toRotation(degrees ? multiply(fromRotation([0, -degrees, 0]), view) : view);
}
