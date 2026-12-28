import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({
  signedIn: true,
  token: "old" as string | null,
  refreshed: "new" as string | null,
  unreachable: false,
  /** Who the stored session belongs to; null once it ended. */
  player: "ana" as string | null,
}));

vi.mock("./account", () => ({
  SessionUnreachable: class SessionUnreachable extends Error {},
  isSignedIn: () => session.signedIn,
  accessToken: async () => session.token,
  watchAccount: () => {
    const mine = session.player;
    return () => session.player !== null && session.player !== mine;
  },
  refreshedAccessToken: async () => {
    if (session.unreachable) {
      const { SessionUnreachable } = await import("./account");
      throw new SessionUnreachable();
    }
    session.token = session.refreshed;
    return session.refreshed;
  },
}));

type Sent = { url: string; auth: string | null; body: Record<string, unknown> | null };

function serve(answer: (sent: Sent) => Response) {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const headers = (init.headers ?? {}) as Record<string, string>;
    const request = { url, auth: headers.Authorization ?? null, body: init.body ? JSON.parse(String(init.body)) : null };
    sent.push(request);
    return answer(request);
  });
  return sent;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const reply = { guess: "ARG", km: 100, bearing: 10, correct: false, status: "playing", hints: 0 };

async function api() {
  vi.stubEnv("NEXT_PUBLIC_DAILY_API_URL", "http://daily.test");
  vi.resetModules();
  return (await import("./daily-api")).dailyApi;
}

beforeEach(() => {
  session.signedIn = true;
  session.player = "ana";
  session.token = "old";
  session.refreshed = "new";
  session.unreachable = false;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("dailyApi", () => {
  it("tells the server how many guesses the device already holds", async () => {
    const sent = serve(() => json(200, reply));
    const dailyApi = await api();
    await dailyApi.guess("hotcold", 151, "ARG", 5);
    await dailyApi.giveUp("hotcold", 151, 6);
    await dailyApi.hint("flag", 151, 2, 3).catch(() => {});
    expect(sent.map((s) => s.body?.prior)).toEqual([5, 6, 3]);
  });

  it("gives up on a read without an answer, and never on a move", async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    const answer = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", (_url: string, { signal }: RequestInit) => {
      signal?.addEventListener("abort", () => answer.reject(signal.reason));
      return signal ? answer.promise : Promise.resolve(json(200, reply));
    });
    const dailyApi = await api();
    await dailyApi.guess("hotcold", 151, "ARG", 0);
    expect(timeout).not.toHaveBeenCalled();
    const read = dailyApi.state("hotcold", 151);
    await vi.waitFor(() => expect(timeout).toHaveBeenCalledOnce());
    limit.abort();
    await expect(read).rejects.toMatchObject({ code: "offline" });
    timeout.mockRestore();
  });

  it("takes an answer that stops halfway as offline", async () => {
    serve(() => new Response(new ReadableStream({ start: (body) => body.error(new DOMException("too long", "TimeoutError")) })));
    const dailyApi = await api();
    await expect(dailyApi.state("hotcold", 151)).rejects.toMatchObject({ code: "offline" });
  });

  it("renews an expired session and plays on with the new token", async () => {
    const sent = serve((s) => (s.auth === "Bearer old" ? json(401, { error: "unauthorized" }) : json(200, reply)));
    const dailyApi = await api();
    await expect(dailyApi.guess("hotcold", 151, "ARG", 0)).resolves.toMatchObject({ guess: "ARG" });
    expect(sent.map((s) => s.auth)).toEqual(["Bearer old", "Bearer new"]);
  });

  // Played as anonymous, a signed-in round would split: part on the server, part only here.
  it("never falls back to anonymous when the session cannot be renewed", async () => {
    session.refreshed = null;
    const sent = serve(() => json(401, { error: "unauthorized" }));
    const dailyApi = await api();
    await expect(dailyApi.guess("hotcold", 151, "ARG", 0)).rejects.toMatchObject({ code: "unauthorized" });
    expect(sent.every((s) => s.auth !== null)).toBe(true);
  });

  // The token lapsed and the device has none to send: signed in, the move must not go out anonymous.
  it("renews a missing token before the first request of a signed-in device", async () => {
    session.token = null;
    const sent = serve(() => json(200, reply));
    const dailyApi = await api();
    await dailyApi.guess("hotcold", 151, "ARG", 0);
    expect(sent.map((s) => s.auth)).toEqual(["Bearer new"]);
  });

  it("sends nothing when a signed-in device has no token and cannot renew one", async () => {
    session.token = null;
    session.refreshed = null;
    const sent = serve(() => json(200, reply));
    const dailyApi = await api();
    await expect(dailyApi.guess("hotcold", 151, "ARG", 0)).rejects.toMatchObject({ code: "unauthorized" });
    expect(sent).toEqual([]);
  });

  it("reads a session that cannot be checked as offline, not as expired", async () => {
    session.token = null;
    session.unreachable = true;
    const sent = serve(() => json(200, reply));
    const dailyApi = await api();
    await expect(dailyApi.guess("hotcold", 151, "ARG", 0)).rejects.toMatchObject({ code: "offline" });
    expect(sent).toHaveLength(0);
  });

  it("does not repeat a refused guess as the player who signed in meanwhile", async () => {
    const sent = serve(() => {
      session.player = "bob";
      return json(401, { error: "unauthorized" });
    });
    const dailyApi = await api();
    await expect(dailyApi.guess("hotcold", 151, "ARG", 0)).rejects.toMatchObject({ code: "offline" });
    expect(sent.map((s) => s.auth)).toEqual(["Bearer old"]);
  });

  it("tells a session that ended during the guess from a change of account", async () => {
    serve(() => {
      session.player = session.refreshed = null;
      return json(401, { error: "unauthorized" });
    });
    const dailyApi = await api();
    await expect(dailyApi.guess("hotcold", 151, "ARG", 0)).rejects.toMatchObject({ code: "unauthorized" });
  });

  it("takes the answer to a guess whose player signed out meanwhile", async () => {
    serve(() => {
      session.player = null;
      return json(200, reply);
    });
    const dailyApi = await api();
    await expect(dailyApi.guess("hotcold", 151, "ARG", 0)).resolves.toEqual(reply);
  });

  it("keeps an answer that comes late from the player who signed in meanwhile", async () => {
    serve(() => {
      session.player = "bob";
      return json(200, { ...reply, correct: true, status: "won" });
    });
    const dailyApi = await api();
    await expect(dailyApi.guess("hotcold", 151, "ARG", 0)).rejects.toMatchObject({ code: "offline" });
  });

  it("takes the answer to an anonymous guess even if the player signs in meanwhile", async () => {
    session.signedIn = false;
    session.token = null;
    session.player = null;
    serve(() => {
      session.player = "bob";
      return json(200, reply);
    });
    const dailyApi = await api();
    await expect(dailyApi.guess("hotcold", 151, "ARG", 0)).resolves.toEqual(reply);
  });

  it("plays anonymous when nobody is signed in", async () => {
    session.signedIn = false;
    session.token = null;
    const sent = serve(() => json(200, reply));
    const dailyApi = await api();
    await dailyApi.guess("hotcold", 151, "ARG", 0);
    expect(sent.map((s) => s.auth)).toEqual([null]);
  });
});

describe("isOver", () => {
  it.each([
    ["a day gone by that was refused", "closed", 150, true],
    // The device's clock may be ahead of the server's around midnight.
    ["today, refused until the server gets there", "closed", 151, false],
    ["a day gone by with the server out of reach", "offline", 150, false],
    ["a day gone by with the token refused", "unauthorized", 150, false],
  ] as const)("%s", async (_, code, day, over) => {
    const { DailyApiError, isOver } = await import("./daily-api");
    expect(isOver(new DailyApiError(code), day, 151)).toBe(over);
  });
});

describe("trips to the server", () => {
  /** What the browser is asked to send, by path. */
  function record() {
    const sent: { path: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      sent.push({ path: new URL(url).pathname, init });
      return json(200, reply);
    });
    return sent;
  }

  it("needs no preflight signed out, nor a new one at every move signed in", async () => {
    const sent = record();
    const dailyApi = await api();
    await dailyApi.guess("hotcold", 151, "ARG", 0);
    session.signedIn = false;
    await dailyApi.guess("hotcold", 151, "ARG", 0);
    expect(sent.map(({ init }) => [init.cache, init.headers])).toEqual([
      [undefined, { "Content-Type": "application/json", Authorization: "Bearer old" }],
      [undefined, {}],
    ]);
  });

  it("opens the connection only when it may have closed", async () => {
    const sent = record();
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    const dailyApi = await api();
    const { warmUp } = await import("./daily-api");
    warmUp();
    warmUp();
    clock.mockReturnValue(40_000);
    await dailyApi.guess("hotcold", 151, "ARG", 0);
    clock.mockReturnValue(55_000);
    warmUp();
    expect(sent.map((s) => s.path)).toEqual(["/healthz", "/v1/daily/guess"]);
    clock.mockReturnValue(65_000);
    warmUp();
    expect(sent.at(-1)?.path).toBe("/healthz");
    clock.mockRestore();
  });

  describe("keeping the connection open", () => {
    let page: EventTarget;
    let tab: EventTarget & { visibilityState: string };
    let sent: { path: string }[];
    let stop: () => void;

    beforeEach(async () => {
      vi.useFakeTimers();
      page = new EventTarget();
      tab = Object.assign(new EventTarget(), { visibilityState: "visible" });
      vi.stubGlobal("window", page);
      vi.stubGlobal("document", tab);
      sent = record();
      await api();
      stop = (await import("./daily-api")).keepWarm();
    });
    afterEach(() => {
      stop();
      vi.useRealTimers();
    });

    const view = (state: "visible" | "hidden") => {
      tab.visibilityState = state;
      tab.dispatchEvent(new Event("visibilitychange"));
      if (state === "visible") page.dispatchEvent(new Event("focus"));
    };

    it("opens it with the round, before any typing", () => {
      expect(sent.map((s) => s.path)).toEqual(["/healthz"]);
    });

    it("never leaves it idle for over 30 s", () => {
      let longest = 0;
      let last = performance.now();
      for (let second = 0; second < 300; second++) {
        const before = sent.length;
        vi.advanceTimersByTime(1000);
        if (sent.length > before) last = performance.now();
        longest = Math.max(longest, performance.now() - last);
      }
      expect(longest).toBeLessThanOrEqual(30_000);
      expect(sent.length).toBeLessThanOrEqual(16);
    });

    it("asks nothing while hidden, and once when the player comes back", () => {
      view("hidden");
      vi.advanceTimersByTime(10 * 60_000);
      expect(sent).toHaveLength(1);
      view("visible");
      expect(sent).toHaveLength(2);
    });

    it("checks a connection that a short absence may have closed", () => {
      view("hidden");
      vi.advanceTimersByTime(5_000);
      view("visible");
      expect(sent).toHaveLength(2);
    });

    it("stops with the round", () => {
      stop();
      vi.advanceTimersByTime(10 * 60_000);
      view("visible");
      expect(sent).toHaveLength(1);
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
