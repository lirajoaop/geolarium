import { expect, test, type Page } from "@playwright/test";
import { CONTENT, ROUTES } from "@/content";
import { FREE_MODES } from "@/engine/free-play";
import { nameOf, send } from "./challenge";
import { stored } from "./player";

const t = CONTENT.pt;

const PHONES = [
  { width: 320, height: 568 },
  { width: 360, height: 660 },
  { width: 390, height: 664 },
];

const stageTop = (page: Page) =>
  page.evaluate(() => document.querySelector("main canvas, main figure")!.getBoundingClientRect().top);

for (const mode of FREE_MODES) {
  for (const { width, height } of PHONES) {
    test(`free ${mode} fits the first screen of a ${width}px phone, and so does the next country`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
      const page = await context.newPage();
      await page.goto(ROUTES.pt.free);
      await page.getByRole("button", { name: t.modes[mode].name, exact: true }).tap();
      const field = page.getByRole("combobox", { name: t.guess.label });
      const submit = page.getByRole("button", { name: t.guess.submit });
      await expect(page.locator("main canvas, main figure")).toBeVisible();
      await expect(field).toBeInViewport({ ratio: 1 });
      await expect(submit).toBeInViewport({ ratio: 1 });

      const target = await page.evaluate(() => JSON.parse(sessionStorage.getItem("geolarium:free")!).round.target as string);
      await send(page, target);
      const next = page.getByRole("button", { name: t.free.next });
      await expect(next).toBeVisible();

      // The title just unlocked sits between the outcome and the buttons, over nothing.
      const notice = page.getByRole("status").filter({ hasText: t.profile.unlocked(1) });
      await expect(notice).toBeVisible();
      const outcome = (await page.getByRole("heading", { name: t.result.won }).boundingBox())!;
      const box = (await notice.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(outcome.y + outcome.height);
      expect(box.y + box.height).toBeLessThanOrEqual((await next.boundingBox())!.y);
      // The stamp of the win does not widen the page.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

      await page.getByRole("heading", { name: nameOf(target) }).last().scrollIntoViewIfNeeded();
      await next.tap();
      await expect(field).toBeInViewport({ ratio: 1 });
      await expect.poll(() => stageTop(page)).toBeGreaterThanOrEqual(0);
      await expect.poll(() => stageTop(page)).toBeLessThanOrEqual(40);
      await context.close();
    });
  }
}

test("the unlock notice stays once seen, and does not come back on another page", async ({ page }) => {
  await page.goto(ROUTES.pt.free);
  await expect(page.locator("main canvas")).toBeVisible();
  const target = await page.evaluate(() => JSON.parse(sessionStorage.getItem("geolarium:free")!).round.target as string);
  await send(page, target);
  const notice = page.getByRole("status").filter({ hasText: t.profile.unlocked(1) });
  await expect(notice).toBeVisible();
  await expect.poll(async () => (await stored(page, "geolarium:profile"))?.seen?.titles.length).toBe(1);
  await expect(notice).toBeVisible();

  await page.getByRole("link", { name: t.menu.lobby, exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.hero);
  await expect(notice).toBeHidden();
});
