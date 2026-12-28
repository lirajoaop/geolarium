import { bearing, compassPoint, type Heading } from "@/engine/geo";
import type { Clue, Round } from "@/engine/round";
import { clueOf } from "@/engine/server-round";
import { km } from "./distances";
import { getCountry } from "./game-data";

/** The distance and bearing from a guess to the round's answer, however the round knows it. */
export function clueFor(round: Round, guess: string): Clue {
  return clueOf(round, guess, km, (from, to) => bearing(getCountry(from).latlng, getCountry(to).latlng));
}

/** `km(guess, target)` for a round, usable where the engine wants a distance function. */
export function roundKm(round: Round): (guess: string, target: string) => number {
  return (guess) => clueFor(round, guess).km;
}

/** Which way to head from a guess to the answer. */
export function headingFor(round: Round, guess: string): Heading {
  const { bearing: degrees } = clueFor(round, guess);
  return { degrees, point: compassPoint(degrees) };
}
