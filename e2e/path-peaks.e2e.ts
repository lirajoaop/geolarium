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

/** Opens the free climb on a right answer whose flight is still to come. */
async function openBefore(page: Page, answers: number) {
  const save = { prompts: QUESTIONS, answers: RAREST.slice(0, answers), flown: answers - 1, recent: [] };
  await page.addInitScript((save) => localStorage.setItem("geolarium:path", save), JSON.stringify(save));
  await page.goto(ROUTES.pt.pathFree);
  const gain = wholeMetres(HEIGHTS[answers] - HEIGHTS[answers - 1], "pt");
  await expect(page.getByRole("button", { name: t.path.fly(gain) })).toBeFocused();
  // The button rests for a moment after the result comes in.
  await page.waitForTimeout(1000);
}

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
    await page.setViewportSize({ width: 320, height: 568 });
    await onCanvas(page, "any", 100);
  });

  test("the balloon slows down beside each peak it passes, and its sign turns green there", async ({ page }) => {
    await openBefore(page, 3);
    await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 60_000 });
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
  });

  test("on Everest the balloon lands before the flag goes up, and the climb ends after it", async ({ page }) => {
    await openBefore(page, 5);
    await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 60_000 });
    const frames = await watchFlight(page);
    const there = frames.findIndex(({ metres }) => metres === SUMMIT_M);
    const flag = firstWith(frames, "everest");
    expect(frames[flag].at - frames[there].at).toBeGreaterThan(1000);
    expect(frames.at(-1)!.at - frames[flag].at).toBeGreaterThan(1000);
    await expect(page.getByRole("heading", { name: t.path.summit })).toBeVisible();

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
    const passes = await page.evaluate(
      (summit) =>
        new Promise<{ name: string; metres: number; at: number }[]>((done) => {
          const card = document.querySelector<HTMLElement>("main section")!;
          const passes: { name: string; metres: number; at: number }[] = [];
          const before = new Set(document.querySelectorAll("[data-passed]"));
          const start = performance.now();
          const read = () => {
            for (const peak of document.querySelectorAll("[data-passed]")) {
              if (before.has(peak)) continue;
              before.add(peak);
              const box = document.querySelector("[data-balloon]")!.getBoundingClientRect();
              const scale = peak.parentElement!.getBoundingClientRect();
              passes.push({ name: peak.textContent!, metres: ((scale.bottom - box.bottom) / (scale.height - box.height / 2)) * summit, at: performance.now() - start });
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
    expect(passes).toHaveLength(3);
    const [fuji, montBlanc, end] = passes;
    for (const [pass, id] of [[fuji, "fuji"], [montBlanc, "montBlanc"]] as const) {
      expect(pass.name).toContain(t.path.peaks[id]);
      expect(Math.abs(pass.metres - heightOf(id))).toBeLessThan(150);
    }
    expect(montBlanc.at - fuji.at).toBeGreaterThan(700);
    expect(end.at).toBeGreaterThan(montBlanc.at + 400);
    expect(end.at).toBeLessThan(4000);
  });
}
