import { expect, test, type Page } from "@playwright/test";
import { CONTENT, ROUTES } from "@/content";
import { GUESS_LIMIT } from "@/engine/overtime";
import type { DailyMode } from "@/engine/types";
import { answerOf, expectPictureFollows, expectScaleInView, misses, nameOf, send, SIDEWAYS, today, touch } from "./challenge";

const t = CONTENT.pt;

/** Phones as Android's keyboard leaves them: the page much shorter than the screen. */
const PHONES = [
  { width: 360, height: 380, screen: 780 },
  { width: 320, height: 300, screen: 568 },
];

/** The whole picture, the field and what shows under it are on screen, one below the other. */
async function expectFits(page: Page, step: string) {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const picture = document.querySelector("main figure, main canvas")!.getBoundingClientRect();
          const form = document.querySelector("main form")!;
          const field = form.querySelector("input")!.getBoundingClientRect();
          const options = [...form.querySelectorAll("[role=option]")].map((option) => option.getBoundingClientRect());
          return (
            picture.top >= 0 &&
            picture.bottom <= field.top &&
            field.bottom <= window.innerHeight &&
            options.every((option) => option.top >= field.bottom && option.bottom <= window.innerHeight)
          );
        }),
      { message: step },
    )
    .toBe(true);
}

for (const mode of ["hotcold", "flag"] satisfies DailyMode[]) {
  for (const { width, height, screen } of PHONES) {
    test(`${mode} stays still above the keyboard of a ${width}px phone`, async ({ browser }) => {
      const [first, second, third] = misses(await answerOf(mode, today()), 3);
      const context = await browser.newContext({
        viewport: { width, height },
        screen: { width, height: screen },
        isMobile: true,
        hasTouch: true,
      });
      const page = await context.newPage();
      await page.goto(ROUTES.pt[mode]);
      const field = page.getByRole("combobox", { name: t.guess.label });
      const scrolled = () => page.evaluate(() => Math.round(window.scrollY));

      await expect(page.locator("main figure, main canvas").first()).toBeVisible();
      await field.tap();
      await expectFits(page, "keyboard up");
      // It all fits before the page stops gliding to the picture, 8 px from the top.
      const picture = page.locator("main figure, main canvas").first();
      await expect.poll(async () => Math.abs((await picture.boundingBox())!.y - 8)).toBeLessThanOrEqual(2);
      const top = await scrolled();

      // Typed key by key: Chrome only scrolls to the field for real typing.
      for (const id of [first, second]) {
        await page.keyboard.type(nameOf(id));
        await expect(page.getByRole("option", { name: nameOf(id), exact: true })).toBeVisible();
        await expectFits(page, `suggestions for ${id}`);
        await touch(page.getByRole("option", { name: nameOf(id), exact: true }));
        await expect(page.getByRole("listitem").filter({ hasText: nameOf(id) })).toBeVisible();
        await expect(field).toBeFocused();
        await expectFits(page, `after ${id}`);
      }

      await page.keyboard.type(nameOf(third));
      await touch(page.getByRole("button", { name: t.guess.submit }));
      await expect(page.getByRole("listitem").filter({ hasText: nameOf(third) })).toBeVisible();
      await expect(field).toBeFocused();
      await expect(field).toHaveValue("");
      await expectFits(page, "after the button");
      expect(Math.abs((await scrolled()) - top)).toBeLessThanOrEqual(2);
      await context.close();
    });
  }
}

test("on a wide touch screen the page does not move by itself with the keyboard up", async ({ browser }) => {
  const [first, second, third] = misses(await answerOf("hotcold", today()), 3);
  const context = await browser.newContext({ viewport: { width: 1024, height: 380 }, screen: { width: 1024, height: 768 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto(ROUTES.pt.hotcold);
  const field = page.getByRole("combobox", { name: t.guess.label });
  await field.tap();
  for (const id of [first, second, third]) {
    await send(page, id);
    await expect(page.getByRole("listitem").filter({ hasText: nameOf(id) })).toBeVisible();
  }
  const scrolled = () => page.evaluate(() => window.scrollY);
  // Longer than the page takes to check its place again.
  await page.waitForTimeout(1000);
  const before = await scrolled();
  await page.waitForTimeout(1000);
  expect(await scrolled()).toBe(before);
  await expect(field).toBeInViewport({ ratio: 1 });
  await context.close();
});

test("on a phone on its side the flag stands beside the whole field", async ({ browser }) => {
  for (const [width, height] of SIDEWAYS) {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await page.goto(ROUTES.pt.flag);
    const flag = page.locator("main figure");
    const field = page.getByRole("combobox", { name: t.guess.label });
    await expect(flag).toBeInViewport({ ratio: 1 });
    await expect(page.getByText(t.flag.left(GUESS_LIMIT.flag), { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("link", { name: t.groups.signInToCount })).toBeInViewport({ ratio: 1 });
    await expect(field).toBeInViewport({ ratio: 1 });
    const [flagBox, fieldBox] = [(await flag.boundingBox())!, (await field.boundingBox())!];
    expect(fieldBox.x).toBeGreaterThan(flagBox.x + flagBox.width);
    // Big enough to recognise.
    expect(flagBox.width).toBeGreaterThanOrEqual(160);
    await context.close();
  }
});

test("on a small landscape tablet the daily flag keeps the chances beside it, and the whole field", async ({ browser }) => {
  for (const [width, height] of [[640, 481], [800, 600], [895, 481]]) {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await page.goto(ROUTES.pt.flag);
    const chances = page.getByText(t.flag.left(GUESS_LIMIT.flag), { exact: true });
    await expect(page.getByRole("combobox", { name: t.guess.label })).toBeInViewport({ ratio: 1 });
    const [flagBox, chancesBox] = [(await page.locator("main figure").boundingBox())!, (await chances.boundingBox())!];
    expect(chancesBox.x).toBeGreaterThan(flagBox.x + flagBox.width);
    await context.close();
  }
});

test("on a phone on its side Hot/Cold stands the globe beside the whole field, before and after a guess", async ({ browser }) => {
  const [first] = misses(await answerOf("hotcold", today()), 1);
  for (const [width, height] of SIDEWAYS) {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await page.goto(ROUTES.pt.hotcold);
    const globe = page.locator("main canvas").first();
    const field = page.getByRole("combobox", { name: t.guess.label });
    const expectBeside = async () => {
      await expect(globe).toBeInViewport({ ratio: 1 });
      await expect(field).toBeInViewport({ ratio: 1 });
      const [globeBox, fieldBox] = [(await globe.boundingBox())!, (await field.boundingBox())!];
      expect(fieldBox.x).toBeGreaterThan(globeBox.x + globeBox.width);
      // Tall enough for the whole balloon over the globe.
      expect(globeBox.height).toBeGreaterThanOrEqual(130);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    };
    await expect(page.getByRole("link", { name: t.groups.signInToCount })).toBeInViewport({ ratio: 1 });
    await expectBeside();
    await send(page, first);
    await expect(page.getByRole("listitem").filter({ hasText: nameOf(first), hasNotText: t.guess.waiting })).toBeVisible();
    await field.blur();
    await page.evaluate(() => window.scrollTo(0, 0));
    await expectBeside();
    await expectScaleInView(page);
    // The line under the globe holds the country and the distance.
    const line = page.locator("main p[aria-hidden=true]").filter({ hasText: nameOf(first) });
    await expect(line).toBeVisible();
    expect(await line.evaluate((p) => p.scrollWidth - p.clientWidth)).toBeLessThanOrEqual(0);
    expect(await line.getByText(nameOf(first), { exact: true }).evaluate((name) => name.clientWidth)).toBeGreaterThan(30);
    await context.close();
  }
});

for (const mode of ["hotcold", "flag"] satisfies DailyMode[]) {
  test(`on a phone on its side the ${mode} picture stays beside the end of the round`, async ({ browser }) => {
    const answer = await answerOf(mode, today());
    const wrong = misses(answer, 3);
    for (const [width, height] of SIDEWAYS) {
      const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
      const page = await context.newPage();
      await page.goto(ROUTES.pt[mode]);
      for (const id of wrong) {
        await send(page, id);
        await expect(page.getByRole("listitem").filter({ hasText: nameOf(id), hasNotText: t.guess.waiting })).toBeVisible();
      }
      if (mode === "hotcold") await page.getByRole("button", { name: t.hotcold.giveUp }).tap();
      else await send(page, answer);
      await expectPictureFollows(page, mode === "hotcold" ? t.result.lost : t.result.won, nameOf(answer));
      await context.close();
    }
  });
}

for (const mode of ["hotcold", "flag"] satisfies DailyMode[]) {
  test(`with the keyboard up on a phone on its side, the ${mode} picture stays beside the field and the suggestions`, async ({ browser }) => {
    for (const [width, height] of [[844, 390], [915, 412]]) {
      const context = await browser.newContext({ viewport: { width, height: 200 }, screen: { width, height }, isMobile: true, hasTouch: true });
      const page = await context.newPage();
      await page.goto(ROUTES.pt[mode]);
      const picture = page.locator("main canvas, main figure").first();
      const field = page.getByRole("combobox", { name: t.guess.label });
      await field.tap();
      await page.keyboard.type("Bra");
      await expect(page.getByRole("option").first()).toBeInViewport({ ratio: 1 });
      await expect(field).toBeInViewport({ ratio: 1 });
      await expect(picture).toBeInViewport({ ratio: 1 });
      const [pictureBox, fieldBox] = [(await picture.boundingBox())!, (await field.boundingBox())!];
      expect(fieldBox.x).toBeGreaterThan(pictureBox.x + pictureBox.width);
      await context.close();
    }
  });
}
