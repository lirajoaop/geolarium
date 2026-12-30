import { expect, test, type Page } from "@playwright/test";
import { CONTENT, ROUTES } from "@/content";

const t = CONTENT.pt;
const DAY = "#4cc0e6";
const NIGHT = "#06283d";

/** The colour a browser gives its bar: the first theme-color of the page that applies. */
const barColor = (page: Page) =>
  page.evaluate(() => {
    const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
    return metas.find((meta) => !meta.media || matchMedia(meta.media).matches)?.content;
  });

test("the browser's bar follows the theme chosen in the game, else the system's", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(ROUTES.pt.lobby);
  await expect.poll(() => barColor(page)).toBe(DAY);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => barColor(page)).toBe(NIGHT);

  await page.getByRole("button", { name: t.theme.toLight }).click();
  await expect.poll(() => barColor(page)).toBe(DAY);
  await page.reload();
  await expect.poll(() => barColor(page)).toBe(DAY);

  // Another page, without loading the document again.
  await page.getByRole("link", { name: t.menu.atlas, exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.atlas.name);
  expect(await barColor(page)).toBe(DAY);

  await page.getByRole("button", { name: t.theme.toDark }).click();
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => barColor(page)).toBe(NIGHT);
});
