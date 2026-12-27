import { expect, test, type Locator, type Page } from "@playwright/test";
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

/**
 * Waits until the overtime actions take taps again after a move: they ignore them
 * for 600 ms, counted from when the phone has drawn it.
 */
const rested = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 700)))),
  );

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
      const note = page.getByRole("status").filter({ hasText: `${t.overtime.hints.region}: ` });
      await rested(page);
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

      await rested(page);
      await touch(giveUp);
      await expect(page.getByRole("heading", { name: t.result.lost })).toBeVisible();
      await expect(page.getByRole("button", { name: t.free.next })).toBeFocused();
      await expect.poll(() => stageTop(page)).toBeGreaterThanOrEqual(0);
      await expect.poll(() => stageTop(page)).toBeLessThanOrEqual(40);
      await context.close();
    });
  }
}

test("a long list of guesses folds on a phone once the round is over, and only there", async ({ browser }) => {
  for (const [mode, width] of [["hotcold", 360], ["flag", 360], ["hotcold", 1200]] as const) {
    const context = await browser.newContext({ viewport: { width, height: 660 } });
    const page = await context.newPage();
    await page.goto(ROUTES.pt.free);
    await page.getByRole("button", { name: t.modes[mode].name, exact: true }).click();
    await expect(page.locator(mode === "flag" ? "main figure" : "main canvas")).toBeVisible();
    const target = await page.evaluate(() => JSON.parse(sessionStorage.getItem("geolarium:free")!).round.target as string);
    const rows = page.getByRole("main").getByRole("listitem").filter({ hasText: /km|✓|fronteira/ });
    const wrong = misses(target, 5);
    for (const [i, id] of wrong.entries()) {
      await send(page, id);
      await expect(rows).toHaveCount(i + 1);
      // Both modes tell the way to go in words; Flag only to screen readers, so its rows keep to one line.
      const row = rows.filter({ hasText: nameOf(id) });
      await expect(row).toHaveText(new RegExp(`${t.hotcold.head} (${Object.values(t.compass).join("|")})$`));
      if (mode === "flag") expect((await row.boundingBox())!.height).toBeLessThan(50);
    }
    await send(page, target);
    await expect(page.getByRole("heading", { name: t.result.won })).toBeVisible();

    // A finger needs more height than a line of text: the link answers just above its letters too.
    const wiki = page.getByRole("link", { name: t.fact.more });
    await wiki.scrollIntoViewIfNeeded();
    const box = (await wiki.boundingBox())!;
    const above = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.textContent, [box.x + 20, box.y - 8]);
    expect(above).toBe(t.fact.more);

    const all = page.getByRole("button", { name: t.result.allGuesses(6) });
    if (width < 896) {
      await expect(rows).toHaveCount(3);
      // Whichever way the list is sorted, the country found stays in view.
      await expect(rows.filter({ hasText: "✓" })).toBeVisible();
      await all.click();
      await expect(page.getByRole("button", { name: t.result.fewerGuesses, expanded: true })).toBeVisible();
    } else {
      await expect(all).toBeHidden();
    }
    await expect(rows).toHaveCount(6);
    await context.close();
  }
});

test("a double tap in overtime costs one move at most, and never the round", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 380 }, screen: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto(ROUTES.pt.free);
  await page.getByRole("button", { name: t.modes.flag.name, exact: true }).tap();
  await expect(page.locator("main figure")).toBeVisible();
  const round = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("geolarium:free")!).round as { target: string; hints: number; status: string });
  const wrong = misses((await round()).target, GUESS_LIMIT.flag);
  const field = page.getByRole("combobox", { name: t.guess.label });
  const giveUp = page.getByRole("button", { name: t.overtime.giveUpShort, exact: true });
  const hint = page.getByRole("button", { name: t.overtime.hintShort(HINT_COST) });
  await field.tap();
  for (const id of wrong.slice(0, -1)) await send(page, id);

  /** Two touches in a row on the same spot, where the first one finds `target`. */
  async function touchTwice(target: Locator, along = 0.5) {
    const { x, y, width, height } = (await target.boundingBox())!;
    for (let i = 0; i < 2; i++) await page.touchscreen.tap(x + width * along, y + height / 2);
  }

  // A suggestion taken, then the same country again, which is refused.
  for (const again of [false, true]) {
    await page.keyboard.type(nameOf(wrong.at(-1)!));
    await expect(page.getByRole("option")).toHaveCount(1);
    await expect.poll(() => stageTop(page)).toBeCloseTo(8, -1);
    await touchTwice(page.getByRole("option"));
    await expect(giveUp).toBeVisible();
    if (again) await expect(page.getByRole("alert").filter({ hasText: t.guess.repeated })).toBeVisible();
    await rested(page);
    expect(await round()).toMatchObject({ hints: 0, status: "playing" });
    await expect(field).toBeFocused();
  }

  // One hint at a time, down to the last one, whose button stays in its place.
  for (let taken = 1; taken <= 5; taken++) {
    await touchTwice(hint, 0.9);
    const once = { hints: Math.min(taken, 4), status: "playing" };
    await expect.poll(round).toMatchObject(once);
    await rested(page);
    expect(await round()).toMatchObject(once);
    await expect(page.getByRole("status").filter({ hasText: `${t.overtime.hints.region}: ` })).toBeVisible();
  }
  await context.close();
});
