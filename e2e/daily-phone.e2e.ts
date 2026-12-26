import { expect, test, type Locator, type Page } from "@playwright/test";
import { CONTENT, ROUTES } from "@/content";
import type { DailyMode } from "@/engine/types";
import { answerOf, misses, nameOf, today } from "./challenge";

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

/** Touches where the element is, as a finger does: `tap()` may scroll the page before touching. */
async function touch(target: Locator) {
  const { x, y, width, height } = (await target.boundingBox())!;
  await target.page().touchscreen.tap(x + width / 2, y + height / 2);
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
