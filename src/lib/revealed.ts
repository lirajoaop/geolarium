/**
 * Countries the atlas has already shown out of the fog, so it knows which ones
 * to unveil with an animation next time. Only a display cache: the event log
 * says what is discovered.
 */
const KEY = "geolarium:revealed";

/** The countries shown unveiled so far, or null if the atlas has never saved any. */
export function loadRevealed(): Set<string> | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return Array.isArray(saved) ? new Set(saved.filter((id): id is string => typeof id === "string")) : null;
  } catch {
    return null;
  }
}

export function saveRevealed(ids: Iterable<string>) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...ids]));
  } catch {
    // Private mode or full storage: the fog lifts again on the next visit.
  }
}
