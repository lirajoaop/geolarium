import { useEffect, useEffectEvent, useState } from "react";
import type { ApiFailure } from "./daily-api";
import { failureOf } from "./groups-api";

type Read<T> = { key: string; data?: T; failure?: ApiFailure };

/**
 * What the server answers to `load`, read again when `key` changes, when the
 * player comes back to the page and on `reload`. After a failure the last
 * answer stays, with the failure beside it.
 */
export function useServerData<T>(key: string, load: () => Promise<T>) {
  const [read, setRead] = useState<Read<T> | null>(null);
  const [asked, setAsked] = useState(0);
  const ask = useEffectEvent(load);

  useEffect(() => {
    let last = 0;
    async function run() {
      const mine = ++last;
      let next: Read<T>;
      try {
        next = { key, data: await ask() };
      } catch (error) {
        next = { key, failure: failureOf(error) };
      }
      // Only the last request counts, and none once the page has moved on.
      if (mine === last) setRead((now) => ("failure" in next && now?.key === key ? { ...now, failure: next.failure } : next));
    }
    void run();
    window.addEventListener("focus", run);
    return () => {
      last = -1;
      window.removeEventListener("focus", run);
    };
  }, [key, asked]);

  const current = read?.key === key ? read : null;
  return {
    data: current?.data,
    failure: current?.failure,
    reload: () => setAsked((n) => n + 1),
    /** Shows what another request already brought, and reads it again: an answer still on its way would be older. */
    replace: (data: T) => {
      setRead({ key, data });
      setAsked((n) => n + 1);
    },
  };
}
