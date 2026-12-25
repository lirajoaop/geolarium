import { useEffect, useEffectEvent, useState } from "react";
import type { ApiFailure } from "./daily-api";
import { failureOf } from "./groups-api";

/** How long a `live` answer stays on screen before it is read again. */
const REREAD_MS = 60_000;

type Read<T> = { key: string; data?: T; failure?: ApiFailure };

/**
 * What the server answers to `load`, read again when `key` changes, when the
 * player comes back to the page and on `reload`. After a failure the last
 * answer stays, with the failure beside it. The `final` failure takes the
 * answer away, and the window getting the focus no longer reads it. A `live`
 * answer is also read again every minute while the page is on screen.
 */
export function useServerData<T>(key: string, load: () => Promise<T>, { final, live = false }: { final?: ApiFailure; live?: boolean } = {}) {
  const [read, setRead] = useState<Read<T> | null>(null);
  const [asked, setAsked] = useState(0);
  const [rereading, setRereading] = useState(false);
  const ask = useEffectEvent(load);

  useEffect(() => {
    let last = 0;
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function readLater() {
      clearTimeout(timer);
      if (live) timer = setTimeout(() => (document.visibilityState === "visible" ? comeBack() : readLater()), REREAD_MS);
    }
    async function run() {
      const mine = ++last;
      readLater();
      let next: Read<T>;
      try {
        next = { key, data: await ask() };
      } catch (error) {
        next = { key, failure: failureOf(error) };
      }
      // Only the last request counts, and none once the page has moved on.
      if (mine !== last) return;
      const ended = final !== undefined && next.failure === final;
      over = ended;
      setRereading(false);
      setRead((now) => ("failure" in next && !ended && now?.key === key ? { ...now, failure: next.failure } : next));
    }
    const comeBack = () => {
      if (over) return;
      setRereading(true);
      void run();
    };
    void run();
    window.addEventListener("focus", comeBack);
    return () => {
      last = -1;
      clearTimeout(timer);
      // Whatever runs this effect again, a page shown again included, starts with a read.
      setRereading(true);
      window.removeEventListener("focus", comeBack);
    };
  }, [key, asked, final, live]);

  const current = read?.key === key ? read : null;
  function readAgain() {
    setRereading(true);
    setAsked((n) => n + 1);
  }
  return {
    /** The latest answer as a whole: another one each time the server is heard. */
    answer: current,
    data: current?.data,
    failure: current?.failure,
    /** Being read again, with the last answer still here. */
    rereading,
    reload: readAgain,
    /** Shows what another request already brought, and reads it again: an answer still on its way would be older. */
    replace: (data: T) => {
      setRead({ key, data });
      readAgain();
    },
  };
}
