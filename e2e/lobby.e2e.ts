import { expect, test, type Page } from "@playwright/test";
import { CONTENT, ROUTES } from "@/content";
import { dateKey, dayIndex } from "@/engine/daily";
import type { PathDay } from "@/engine/path-days";

/** Three questions answered of today's climb. */
const climbInPlay = (): PathDay => ({ prompts: ["landlocked", "island", "border:BRA", "border:FRA", "currency:EUR"], answers: ["BOL", "CUB", "ARG"], bands: [3, 3, 1], flown: 3 });

/** Opens the lobby with rounds of this many guesses in play today, and with a climb of three answers beside them; none of it for a new player. */
async function openLobby(page: Page, path: string, guesses: number) {
  const round = { target: "BRA", guesses: Array(guesses).fill("ARG"), status: "playing", hints: 0 };
  const day = dayIndex(dateKey(new Date()));
  const today = guesses ? { [day]: round } : {};
  await page.goto(path);
  await page.evaluate(([progress, climbs]) => {
    localStorage.setItem("geolarium:progress", JSON.stringify(progress));
    localStorage.setItem("geolarium:climb-daily", JSON.stringify(climbs));
  }, [
    { version: 2, daily: { hotcold: today, flag: today }, events: [] },
    { version: 1, days: guesses ? { [day]: climbInPlay() } : {} },
  ] as const);
  await page.reload();
}

test("the climb of the day comes first and can be started from the first screen of a phone", async ({ browser }) => {
  for (const viewport of [{ width: 320, height: 568 }, { width: 360, height: 660 }, { width: 375, height: 667 }, { width: 412, height: 915 }]) {
    const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    for (const locale of ["pt", "en"] as const) {
      const { start, resume } = CONTENT[locale].path;
      for (const [guesses, label] of [[0, start], [12, resume(3, 5)]] as const) {
        await openLobby(page, ROUTES[locale].lobby, guesses);
        const first = page.getByRole("main").getByRole("link").first();
        await expect(first).toHaveAttribute("href", ROUTES[locale].path);
        const button = first.getByText(label, { exact: true });
        const menu = page.locator("nav").last();
        // The button is drawn again once the browser reads the progress, so it may be gone while measured.
        await expect(async () => {
          const [box, menuBox] = [await button.boundingBox(), await menu.boundingBox()];
          expect(box!.y + box!.height, `${label} at ${viewport.width} px`).toBeLessThan(menuBox!.y);
        }).toPass();
      }
    }
    await context.close();
  }
});

test("the climb of the day can be started from the first screen of a phone on its side and of a computer", async ({ page }) => {
  for (const locale of ["pt", "en"] as const) {
    const { start, resume } = CONTENT[locale].path;
    for (const [guesses, label] of [[0, start], [12, resume(3, 5)]] as const) {
      await openLobby(page, ROUTES[locale].lobby, guesses);
      const main = page.getByRole("main");
      const first = main.getByRole("link").first();
      await expect(first).toHaveAttribute("href", ROUTES[locale].path);
      const button = first.getByText(label, { exact: true });
      for (const [width, height] of [[568, 320], [640, 360], [740, 360], [844, 390], [932, 430], [800, 600], [1024, 768], [1280, 720], [1366, 768]]) {
        await page.setViewportSize({ width, height });
        const size = `${label} at ${width}x${height}`;
        // Drawn again once the browser reads the progress, so it may be gone while measured.
        await expect(async () => {
          // The floating menu covers the bottom of the narrower ones.
          const menu = await page.locator("nav").last().boundingBox();
          const box = (await button.boundingBox())!;
          expect((menu?.y ?? height) - box.y - box.height, `room under ${size}`).toBeGreaterThanOrEqual(12);
          expect(box.height, `height of ${size}`).toBeGreaterThanOrEqual(44);
          const [title, card] = [(await main.getByRole("heading", { level: 1 }).boundingBox())!, (await first.boundingBox())!];
          expect(title.x + title.width <= card.x || title.y + title.height <= card.y, `title clear of the card, ${size}`).toBe(true);
        }).toPass();
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `page at ${width} px`).toBe(width);
      }
    }
  }
});

test("the cards of the modes keep their shape, with the button on one line", async ({ page }) => {
  for (const width of [320, 375, 412, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const locale of ["pt", "en"] as const) {
      const { card, path } = CONTENT[locale];
      for (const [guesses, label, climb] of [
        [0, width < 768 ? card.playShort : card.play, path.start],
        [12, card.resume(12), path.resume(3, 5)],
      ] as const) {
        await openLobby(page, ROUTES[locale].lobby, guesses);
        const main = page.getByRole("main");
        const buttons = main.getByText(label, { exact: true });
        await expect(buttons).toHaveCount(2);
        for (const button of [main.getByText(climb, { exact: true }), ...(await buttons.all())]) {
          // Drawn again once the browser reads the progress, so it may be gone while measured.
          await expect(async () => {
            const lines = await button.evaluate((el) => {
              const text = document.createRange();
              text.selectNodeContents(el);
              return text.getClientRects().length;
            });
            expect(lines, `${label} at ${width} px`).toBe(1);
          }).toPass();
        }
        // The drawing stays on the right of its card.
        const misplaced = await page.getByRole("main").getByRole("list").first().getByRole("link").evaluateAll((cards) =>
          cards.filter((card) => {
            const box = card.getBoundingClientRect();
            const art = card.querySelector("svg")!.getBoundingClientRect();
            return box.right - art.right > 40 || art.top - box.top > 40;
          }).length,
        );
        expect(misplaced, `drawings at ${width} px`).toBe(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `page at ${width} px`).toBe(width);
      }
    }
  }
});
