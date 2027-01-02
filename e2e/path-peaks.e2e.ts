import { expect, test, type Page } from "@playwright/test";
import { CONTENT, ROUTES } from "@/content";
import { PEAKS, type PeakId } from "@/engine/peaks";
import { SUMMIT_M } from "@/engine/prompts";
import { wholeMetres } from "@/lib/metres";
import { onCanvas } from "./canvas";

const t = CONTENT.pt;
const QUESTIONS = ["border:BRA", "language:por", "region:Oceania", "landlocked", "border:CHN"];
/** One of the rarest of each question: all five reach the summit. */
const RAREST = ["GUY", "STP", "MHL", "BWA", "BTN"];
/** The height after each of them. */
const HEIGHTS = [0, 1770, 3540, 5309, 7079, SUMMIT_M];
const heightOf = (id: PeakId) => PEAKS.find((peak) => peak.id === id)!.height;

/** Opens the free climb on a right answer whose flight is still to come. A reload finds what the game left. */
async function openBefore(page: Page, answers: number) {
  const save = { prompts: QUESTIONS, answers: RAREST.slice(0, answers), flown: answers - 1, recent: [] };
  await page.addInitScript((save) => {
    if (!localStorage.getItem("geolarium:path")) localStorage.setItem("geolarium:path", save);
  }, JSON.stringify(save));
  await page.goto(ROUTES.pt.pathFree);
  const gain = wholeMetres(HEIGHTS[answers] - HEIGHTS[answers - 1], "pt");
  await expect(page.getByRole("button", { name: t.path.fly(gain) })).toBeFocused();
  // The button rests for a moment after the result comes in.
  await page.waitForTimeout(1000);
}

/** Writes down each news as it comes and goes, with its time. */
const recordNews = (page: Page) =>
  page.evaluateHandle(() => {
    const status = document.querySelector("main [role=status]")!;
    const news: { text: string; at: number }[] = [];
    new MutationObserver(() => {
      const text = status.textContent!;
      if (text !== (news.at(-1)?.text ?? "")) news.push({ text, at: performance.now() });
    }).observe(status, { childList: true, characterData: true, subtree: true });
    return news;
  });
const passed = (id: PeakId) => t.path.passed(t.path.peaks[id]);

type Frame = { at: number; metres: number; passed: string[] };

/** Takes the result in and follows the flight frame by frame, on the clock of the frames: the height written and the peaks marked as passed. */
function watchFlight(page: Page) {
  return page.evaluate(
    () =>
      new Promise<Frame[]>((done) => {
        const card = document.querySelector<HTMLElement>("main section")!;
        const meter = document.querySelector("main p .tabular-nums")!;
        const frames: Frame[] = [];
        // Along with the frames of the page, as one asked for here would make its clock run faster.
        const next = window.requestAnimationFrame.bind(window);
        let last = 0;
        const read = (at: number) => {
          if (at === last) return;
          last = at;
          const passed = [...document.querySelectorAll("[data-passed]")].map((peak) => peak.textContent!);
          frames.push({ at, metres: Number(meter.textContent!.replace(/\D/g, "")), passed });
          if (card.inert || frames.length < 3) return;
          window.requestAnimationFrame = next;
          done(frames);
        };
        window.requestAnimationFrame = (draw) =>
          next((at) => {
            draw(at);
            read(at);
          });
        card.querySelector<HTMLElement>("button[aria-describedby]")!.click();
      }),
  );
}

/** The peaks marked at a frame, by their names. */
const marked = (frame: Frame) => PEAKS.filter(({ id }) => frame.passed.some((text) => text.includes(t.path.peaks[id]))).map(({ id }) => id);
const firstWith = (frames: Frame[], id: PeakId) => frames.findIndex((frame) => marked(frame).includes(id));

test.describe("in 3D", () => {
  test.beforeEach(async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Only Chrome draws it without a graphics card in the time of a test.");
    test.slow();
    await page.setViewportSize({ width: 320, height: 568 });
    await onCanvas(page, "any", 100);
  });

  test("the balloon slows down beside each peak it passes, and its sign turns green there", async ({ page }) => {
    await openBefore(page, 3);
    await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 60_000 });
    const news = await recordNews(page);
    const frames = await watchFlight(page);
    expect(marked(frames[0])).toEqual(["neblina"]);
    for (const id of ["fuji", "montBlanc"] as const) {
      const here = firstWith(frames, id);
      expect(frames[here].metres).toBeGreaterThanOrEqual(heightOf(id));
      expect(frames[here - 1].metres).toBeLessThanOrEqual(heightOf(id));
      // Half a second later it is still beside it.
      expect(frames[here + 5].metres).toBeLessThan(heightOf(id) + 60);
    }
    for (const [i, frame] of frames.slice(1).entries()) expect(frame.metres).toBeGreaterThanOrEqual(frames[i].metres);
    expect(frames.at(-1)!.metres).toBe(HEIGHTS[3]);
    expect(frames.at(-1)!.at - frames[0].at).toBeLessThan(7500);
    await expect(page.getByRole("status").first()).toBeEmpty();
    expect((await news.jsonValue()).map(({ text }) => text)).toEqual([t.path.climbing, passed("fuji"), passed("montBlanc"), ""]);
  });

  test("when the 3D gives up halfway the climb goes on, and the peak still ahead is in the news once", async ({ page }) => {
    await openBefore(page, 3);
    await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 60_000 });
    const news = await recordNews(page);
    await page.getByRole("button", { name: /^Subir/ }).click();
    await expect(page.locator("[data-passed]", { hasText: t.path.peaks.fuji })).toBeAttached();
    await page.locator("canvas").evaluate((canvas: HTMLCanvasElement) => canvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext());
    await expect(page.locator("[data-balloon]")).toBeVisible();
    await expect(page.getByText(t.path.progress(4, QUESTIONS.length))).toBeVisible();
    await expect(page.getByText(t.path.metres(wholeMetres(HEIGHTS[3], "pt")), { exact: true })).toBeVisible();
    await expect(page.getByRole("status").first()).toBeEmpty();
    const told = await news.jsonValue();
    expect(told.map(({ text }) => text)).toEqual([t.path.climbing, passed("fuji"), passed("montBlanc"), ""]);
    expect(told[2].at - told[1].at).toBeGreaterThan(1900);
  });

  test("on Everest the balloon lands before the flag goes up, and the climb ends after it", async ({ page }) => {
    await openBefore(page, 5);
    await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 60_000 });
    const news = await recordNews(page);
    const frames = await watchFlight(page);
    const there = frames.findIndex(({ metres }) => metres === SUMMIT_M);
    const flag = firstWith(frames, "everest");
    expect(frames[flag].at - frames[there].at).toBeGreaterThan(1000);
    expect(frames.at(-1)!.at - frames[flag].at).toBeGreaterThan(1000);
    await expect(page.getByRole("heading", { name: t.path.summit })).toBeVisible();
    // The title takes the place of the news, which would cover the summit.
    expect((await news.jsonValue()).map(({ text }) => text)).toEqual([t.path.climbing, t.path.summit, ""]);

    // Opened again, it is where it ended, with nothing to arrive at.
    await page.reload();
    await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 60_000 });
    await expect(page.locator("[data-ready] [data-passed]")).toHaveCount(PEAKS.length);
    await expect(page.getByRole("status").first()).toBeEmpty();
  });
});

for (const { width, height } of [{ width: 320, height: 568 }, { width: 740, height: 360 }, { width: 1280, height: 720 }]) {
  test(`beside the drawn scale, the name of each peak turns green as the balloon is there, at ${width}x${height}`, async ({ page }) => {
    await onCanvas(page, "off");
    await page.setViewportSize({ width, height });
    await openBefore(page, 3);
    // Until the game gives up on the 3D there is no balloon to watch, and a flight ends at once. Then it draws this globe.
    await expect(page.getByRole("main").getByRole("img", { name: /^Globo/ })).toBeVisible();
    const news = await recordNews(page);
    const passes = await page.evaluate(
      (summit) =>
        new Promise<{ name: string; metres: number; at: number }[]>((done) => {
          const card = document.querySelector<HTMLElement>("main section")!;
          const passes: { name: string; metres: number; at: number }[] = [];
          const before = new Set<Element>();
          const start = performance.now();
          const read = () => {
            const marked = [...document.querySelectorAll("[data-passed]")].filter((peak) => !before.has(peak));
            for (const peak of marked) {
              before.add(peak);
              const pass = { name: peak.textContent!, metres: 0, at: performance.now() - start };
              passes.push(pass);
              // In the middle of its stop, as the balloon and the names don't start on the same frame.
              setTimeout(() => {
                const box = document.querySelector("[data-balloon]")!.getBoundingClientRect();
                const scale = peak.parentElement!.getBoundingClientRect();
                pass.metres = ((scale.bottom - box.bottom) / (scale.height - box.height / 2)) * summit;
              }, 250);
            }
            if (card.inert || performance.now() - start < 500) return requestAnimationFrame(read);
            passes.push({ name: "", metres: 0, at: performance.now() - start });
            done(passes);
          };
          card.querySelector<HTMLElement>("button[aria-describedby]")!.click();
          requestAnimationFrame(read);
        }),
      SUMMIT_M,
    );
    // The scale comes in with the flight, and with the peak of the ones before.
    expect(passes).toHaveLength(4);
    const [neblina, fuji, montBlanc, end] = passes;
    for (const [pass, id] of [[neblina, "neblina"], [fuji, "fuji"], [montBlanc, "montBlanc"]] as const) expect(pass.name).toContain(t.path.peaks[id]);
    for (const [pass, id] of [[fuji, "fuji"], [montBlanc, "montBlanc"]] as const) {
      expect(Math.abs(pass.metres - heightOf(id))).toBeLessThan(150);
    }
    expect(montBlanc.at - fuji.at).toBeGreaterThan(700);
    expect(end.at).toBeGreaterThan(montBlanc.at + 400);
    expect(end.at).toBeLessThan(4000);

    // The peaks come close to each other, and each one stays in the news for as long as it takes to read.
    await expect(page.getByRole("status").first()).toBeEmpty();
    const [, first, second, none, ...rest] = await news.jsonValue();
    expect([first.text, second.text, none.text, rest]).toEqual([passed("fuji"), passed("montBlanc"), "", []]);
    expect(second.at - first.at).toBeGreaterThan(1900);
    expect(none.at - second.at).toBeGreaterThan(1900);
  });
}

test("with less motion nothing waits for the balloon, and every peak is still in the news", async ({ page }) => {
  await onCanvas(page, "off");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openBefore(page, 3);
  const news = await recordNews(page);
  await page.getByRole("button", { name: /^Subir/ }).click();
  await expect(page.getByText(t.path.progress(4, QUESTIONS.length))).toBeVisible({ timeout: 1000 });
  await expect(page.getByRole("status").first()).toBeEmpty();
  const told = (await news.jsonValue()).map(({ text }) => text).filter((text) => text !== t.path.climbing);
  expect(told).toEqual([passed("fuji"), passed("montBlanc"), ""]);
});
