import { expect, test, type Page } from "@playwright/test";
import { CONTENT, ROUTES } from "@/content";
import { dateKey, dayIndex } from "@/engine/daily";

/** Opens the lobby with rounds of this many guesses in play today; none for a new player. */
async function openLobby(page: Page, path: string, guesses: number) {
  const round = { target: "BRA", guesses: Array(guesses).fill("ARG"), status: "playing", hints: 0 };
  const today = guesses ? { [dayIndex(dateKey(new Date()))]: round } : {};
  await page.goto(path);
  await page.evaluate((progress) => localStorage.setItem("geolarium:progress", JSON.stringify(progress)), {
    version: 2,
    daily: { hotcold: today, flag: today },
    events: [],
  });
  await page.reload();
}

test("the first challenge can be started from the first screen of a phone", async ({ browser }) => {
  for (const viewport of [{ width: 320, height: 568 }, { width: 360, height: 660 }, { width: 390, height: 664 }]) {
    const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    for (const locale of ["pt", "en"] as const) {
      const { playShort, resume } = CONTENT[locale].card;
      for (const [guesses, label] of [[0, playShort], [12, resume(12)]] as const) {
        await openLobby(page, ROUTES[locale].lobby, guesses);
        const button = page.getByRole("main").getByText(label, { exact: true }).first();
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

test("the cards of the modes keep their shape, with the button on one line", async ({ page }) => {
  for (const width of [320, 375, 412, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const locale of ["pt", "en"] as const) {
      const { play, playShort, resume } = CONTENT[locale].card;
      for (const [guesses, label] of [[0, width < 768 ? playShort : play], [12, resume(12)]] as const) {
        await openLobby(page, ROUTES[locale].lobby, guesses);
        const buttons = page.getByRole("main").getByText(label, { exact: true });
        await expect(buttons).toHaveCount(2);
        for (const button of await buttons.all()) {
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
