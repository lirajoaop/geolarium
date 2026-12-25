import { useSyncExternalStore } from "react";

/** The group whose board the player looked at last, on this device. */
const KEY = "geolarium:group";
const listeners = new Set<() => void>();
/** Holds the choice where storage is blocked. */
let chosen: string | null = null;

export function chooseGroup(id: string) {
  chosen = id;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // Kept for this visit only.
  }
  listeners.forEach((l) => l());
}

/** The choice as it is now, for code outside React. */
export function chosenGroup(): string | null {
  try {
    return (chosen ??= localStorage.getItem(KEY));
  } catch {
    return chosen;
  }
}

export const useChosenGroup = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    chosenGroup,
    () => null,
  );
