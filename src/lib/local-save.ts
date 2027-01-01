"use client";

/**
 * A value kept in localStorage and shared by every component. `update` starts
 * from what is stored at that moment, so a tab left behind never writes over
 * what another one saved.
 */
export function localSave<T>(key: string, parse: (raw: unknown) => T) {
  const listeners = new Set<() => void>();
  /** The value as last read or written, and the text it was stored as (null when there is none). */
  let cache: { value: T; raw: string | null } | null = null;

  const notify = () => listeners.forEach((listener) => listener());

  function load(raw: string | null): T {
    try {
      return parse(JSON.parse(raw ?? "null"));
    } catch {
      return parse(null);
    }
  }

  /** What is stored now, unless it is what this tab last saw. */
  function latest(): T {
    let raw = cache?.raw ?? null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      // Without storage the value lasts as long as the page.
    }
    if (!cache || cache.raw !== raw) cache = { value: load(raw), raw };
    return cache.value;
  }

  function reload() {
    const before = cache?.value;
    if (latest() !== before) notify();
  }

  if (typeof window !== "undefined") {
    window.addEventListener("storage", (event) => {
      // A null key means the whole storage was cleared.
      if (event.key === null || event.key === key) reload();
    });
    // A page restored by the Back button missed what other pages saved meanwhile.
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) reload();
    });
  }

  return {
    read: (): T => cache?.value ?? latest(),
    update(change: (value: T) => T) {
      const before = cache?.value;
      const now = latest();
      const value = change(now);
      if (value !== now) {
        const raw = JSON.stringify(value);
        cache = { value, raw: cache!.raw };
        try {
          localStorage.setItem(key, raw);
          cache.raw = raw;
        } catch {
          // Private mode or full storage: the value lasts as long as the page.
        }
      }
      if (value !== before) notify();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
