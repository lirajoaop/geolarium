import { LONGEST_RETRY_MS, RETRY_MS, WAKE_MS } from "./account";

/**
 * Runs `read` at once and, while it fails, again after a growing wait and when
 * the network or the player comes back, one at a time. It ends with the first
 * success. Returns what stops it before that.
 */
export function readUntilDone(read: () => Promise<void>): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retryMs = RETRY_MS;
  let reading = false;
  /** The network or the player came back while a read was on the way. */
  let woken = false;
  let stopped = false;

  function readIn(ms: number) {
    clearTimeout(timer);
    timer = setTimeout(() => void attempt(), ms);
  }

  const onWake = () => {
    if (document.visibilityState !== "visible") return;
    if (reading) woken = true;
    else readIn(WAKE_MS);
  };

  function stop() {
    stopped = true;
    clearTimeout(timer);
    window.removeEventListener("online", onWake);
    window.removeEventListener("focus", onWake);
    document.removeEventListener("visibilitychange", onWake);
  }

  async function attempt() {
    reading = true;
    woken = false;
    try {
      await read();
      stop();
    } catch {
      if (stopped) return;
      if (woken) return readIn(WAKE_MS);
      readIn(retryMs);
      retryMs = Math.min(retryMs * 2, LONGEST_RETRY_MS);
    } finally {
      reading = false;
    }
  }

  window.addEventListener("online", onWake);
  window.addEventListener("focus", onWake);
  document.addEventListener("visibilitychange", onWake);
  void attempt();
  return stop;
}
