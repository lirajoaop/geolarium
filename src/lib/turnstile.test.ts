import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Callbacks = Record<string, (value?: string) => unknown>;
type Script = { src: string; onload: () => void; onerror: () => void; remove: () => void };

/** The scripts the page asked for, and the widgets it rendered and removed. */
let scripts: Script[];
let rendered: (Callbacks & { size: string; theme: string; language: string; sitekey: string })[];
let removed: string[];

const asked = vi.fn();
const container = (clientWidth = 320) => ({ clientWidth }) as HTMLElement;
const flush = () => vi.advanceTimersByTimeAsync(0);

async function open(siteKey = "site-key", theme?: string) {
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", siteKey);
  vi.stubGlobal("document", {
    documentElement: { dataset: { theme } },
    createElement: () => ({ remove: () => {} }),
    head: { append: (script: Script) => scripts.push(script) },
  });
  vi.resetModules();
  return import("./turnstile");
}

/** Cloudflare's script arrives. */
async function arrive() {
  vi.stubGlobal("window", {
    turnstile: {
      render: (_: HTMLElement, options: (typeof rendered)[number]) => `widget-${rendered.push(options)}`,
      remove: (widget: string) => removed.push(widget),
    },
  });
  scripts.at(-1)!.onload();
  await flush();
}

beforeEach(() => {
  scripts = [];
  rendered = [];
  removed = [];
  asked.mockClear();
  vi.useFakeTimers();
  vi.stubGlobal("window", {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("the challenge before a sign-in code", () => {
  it("does not exist without a site key", async () => {
    const { CHALLENGE_ENABLED, prepareChallenge } = await open("");
    prepareChallenge();
    expect(CHALLENGE_ENABLED).toBe(false);
    expect(scripts).toEqual([]);
  });

  it("downloads the script once, and runs a new challenge for each request", async () => {
    const { prepareChallenge, solveChallenge } = await open();
    prepareChallenge();
    prepareChallenge();
    const first = solveChallenge(container(), "pt-BR", asked);
    await arrive();
    rendered[0].callback("one");
    expect(await first).toBe("one");

    const second = solveChallenge(container(), "pt-BR", asked);
    await flush();
    rendered[1].callback("two");
    expect(await second).toBe("two");
    expect(scripts).toHaveLength(1);
    expect(removed).toEqual(["widget-1", "widget-2"]);
  });

  it.each([
    [320, "dark", "pt-BR", { size: "flexible", theme: "dark", language: "pt-br" }],
    [253, undefined, "en", { size: "compact", theme: "auto", language: "en" }],
  ])("fits a container %i px wide in the page's theme and language", async (width, theme, language, look) => {
    const { solveChallenge } = await open("site-key", theme);
    const token = solveChallenge(container(width), language, asked);
    await arrive();
    expect(rendered[0]).toMatchObject({ ...look, sitekey: "site-key" });
    rendered[0].callback("token");
    await token;
  });

  it.each(["error-callback", "timeout-callback", "unsupported-callback"])("gives no token on %s", async (failure) => {
    const { solveChallenge } = await open();
    const token = solveChallenge(container(), "en", asked);
    await arrive();
    rendered[0][failure]();
    expect(await token).toBeNull();
    expect(removed).toEqual(["widget-1"]);
  });

  it("gives no token when the script is blocked, and asks for it again next time", async () => {
    const { solveChallenge } = await open();
    const blocked = solveChallenge(container(), "en", asked);
    scripts[0].onerror();
    expect(await blocked).toBeNull();

    const token = solveChallenge(container(), "en", asked);
    expect(scripts).toHaveLength(2);
    await arrive();
    rendered[0].callback("token");
    expect(await token).toBe("token");
  });

  it("gives up on a script that never answers, and renders nothing if it arrives later", async () => {
    const { solveChallenge } = await open();
    const token = solveChallenge(container(), "en", asked);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await token).toBeNull();
    await arrive();
    expect(rendered).toEqual([]);
  });

  it("waits for as long as the player takes to interact", async () => {
    const { solveChallenge } = await open();
    const token = solveChallenge(container(), "en", asked);
    await arrive();
    expect(asked).not.toHaveBeenCalled();
    rendered[0]["before-interactive-callback"]();
    expect(asked).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(120_000);
    rendered[0].callback("token");
    expect(await token).toBe("token");
  });
});
