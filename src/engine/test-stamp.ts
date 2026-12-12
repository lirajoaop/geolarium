import type { Stamp } from "./events";

let next = 0;

/** A fresh event id and time for tests. */
export function stamp(): Stamp {
  next++;
  return { id: `test:${next}`, at: next };
}
