import { expect, test, type Page } from "@playwright/test";
import { CONTENT, ROUTES } from "@/content";
import { FREE_MODES } from "@/engine/free-play";
import { GUESS_LIMIT } from "@/engine/overtime";
import { HINT_COST } from "@/engine/scoring";
import { misses, nameOf, send, touch } from "./challenge";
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

      // The page glides back to the stage, with the country found in view.
      await expect.poll(() => stageTop(page)).toBeGreaterThanOrEqual(0);
      await expect.poll(() => stageTop(page)).toBeLessThanOrEqual(40);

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

/** Phones as Android's keyboard leaves them: the page much shorter than the screen. */
const TYPING = [
  { width: 360, height: 380, screen: 780 },
  { width: 320, height: 300, screen: 568 },
];

for (const mode of FREE_MODES) {
  for (const { width, height, screen } of TYPING) {
    test(`${mode} overtime plays above the keyboard of a ${width}px phone`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height }, screen: { width, height: screen }, isMobile: true, hasTouch: true });
      const page = await context.newPage();
      await page.goto(ROUTES.pt.free);
      await page.getByRole("button", { name: t.modes[mode].name, exact: true }).tap();
      const target = await page.evaluate(() => JSON.parse(sessionStorage.getItem("geolarium:free")!).round.target as string);
      const field = page.getByRole("combobox", { name: t.guess.label });
      await field.tap();
      const wrong = misses(target, GUESS_LIMIT[mode]);
      for (const id of wrong) await send(page, id);

      const hint = page.getByRole("button", { name: t.overtime.hintShort(HINT_COST) });
      const giveUp = page.getByRole("button", { name: t.overtime.giveUpShort, exact: true });
      await expect.poll(() => stageTop(page)).toBeCloseTo(8, -1);
      await expect(hint).toBeInViewport({ ratio: 1 });
      await expect(giveUp).toBeInViewport({ ratio: 1 });

      // The hint shows by the field, which keeps the keyboard, and the page stays still.
      const note = page.getByRole("alert").filter({ hasText: `${t.overtime.hints.region}: ` });
      await expect(page.locator("main form [inert]")).toHaveCount(0);
      await touch(hint);
      await expect(note).toBeInViewport({ ratio: 1 });
      await expect(field).toBeFocused();
      await expect(giveUp).toBeInViewport({ ratio: 1 });
      expect(await stageTop(page)).toBeCloseTo(8, -1);

      // The suggestions take their place while typing.
      await page.keyboard.type("bra");
      await expect(page.getByRole("option").first()).toBeInViewport({ ratio: 1 });
      await expect(giveUp).toBeHidden();
      await field.fill("");

      await touch(giveUp);
      await expect(page.getByRole("heading", { name: t.result.lost })).toBeVisible();
      await expect(page.getByRole("button", { name: t.free.next })).toBeFocused();
      await expect.poll(() => stageTop(page)).toBeGreaterThanOrEqual(0);
      await expect.poll(() => stageTop(page)).toBeLessThanOrEqual(40);
      await context.close();
    });
  }
}

test("a second tap on a suggestion does not reach the overtime actions", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 380 }, screen: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto(ROUTES.pt.free);
  await expect(page.locator("main canvas")).toBeVisible();
  const target = await page.evaluate(() => JSON.parse(sessionStorage.getItem("geolarium:free")!).round.target as string);
  const wrong = misses(target, GUESS_LIMIT.hotcold);
  await page.getByRole("combobox", { name: t.guess.label }).tap();
  for (const id of wrong.slice(0, -1)) await send(page, id);
  await page.keyboard.type(nameOf(wrong.at(-1)!));
  const box = (await page.getByRole("option").first().boundingBox())!;
  await page.touchscreen.tap(box.x + 40, box.y + box.height / 2);
  await expect(page.getByRole("button", { name: t.overtime.giveUpShort, exact: true })).toBeVisible();
  await page.touchscreen.tap(box.x + 40, box.y + box.height / 2);
  const hints = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("geolarium:free")!).round.hints as number);
  expect(await hints()).toBe(0);
  await context.close();
});
