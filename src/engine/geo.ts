/** Initial great-circle bearing in degrees (0 = north, clockwise) from a to b, both [lat, lng]. */
export function bearing([lat1, lng1]: readonly [number, number], [lat2, lng2]: readonly [number, number]): number {
  const rad = Math.PI / 180;
  const φ1 = lat1 * rad;
  const φ2 = lat2 * rad;
  const Δλ = (lng2 - lng1) * rad;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return ((Math.atan2(y, x) / rad) % 360 + 360) % 360;
}

export const COMPASS_POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
export type CompassPoint = (typeof COMPASS_POINTS)[number];

/** The nearest of the eight compass points to a bearing. */
export function compassPoint(degrees: number): CompassPoint {
  return COMPASS_POINTS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];
}

export type Heading = { degrees: number; point: CompassPoint };

/** Where to head from one place to another: the initial great-circle bearing and its compass point. Both [lat, lng]. */
export function heading(from: readonly [number, number], to: readonly [number, number]): Heading {
  const degrees = bearing(from, to);
  return { degrees, point: compassPoint(degrees) };
}

/**
 * The point `degrees` of arc away from a [longitude, latitude] point along a
 * bearing: where an arrow leaving that point towards a hidden place may aim.
 */
export function pointToward([lng, lat]: readonly [number, number], bearingDegrees: number, degrees = 30): [number, number] {
  const rad = Math.PI / 180;
  const d = degrees * rad;
  const brg = bearingDegrees * rad;
  const φ1 = lat * rad;
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(d) + Math.cos(φ1) * Math.sin(d) * Math.cos(brg));
  const λ2 =
    lng * rad + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(φ1), Math.cos(d) - Math.sin(φ1) * Math.sin(φ2));
  return [((((λ2 / rad + 180) % 360) + 360) % 360) - 180, φ2 / rad];
}
