import { expect, test } from "@playwright/test";
import { CONTENT, ROUTES } from "@/content";

for (const [locale, path] of [["pt", "/nao-existe"], ["en", "/en/nowhere"]] as const) {
  test(`${path} says so in its language and leads back to the game`, async ({ page }) => {
    const t = CONTENT[locale];
    const response = await page.goto(path);
    expect(response!.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.lost.title);
    await page.getByRole("link", { name: t.lost.home }).click();
    await expect(page).toHaveURL(ROUTES[locale].lobby);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.hero);
  });
}

test("a screen that fails to open can be tried again", async ({ page }) => {
  const { crash, guess } = CONTENT.pt;
  // No country can be drawn from this, so the round has no target.
  await page.addInitScript(() => {
    const random = Math.random;
    Math.random = () => NaN;
    Object.assign(window, { heal: () => (Math.random = random) });
  });
  await page.goto(ROUTES.pt.free);
  await expect(page.getByRole("alert").filter({ hasText: crash.title })).toBeVisible();
  await page.evaluate(() => (window as unknown as { heal: () => void }).heal());
  await page.getByRole("button", { name: crash.retry }).click();
  await expect(page.getByRole("combobox", { name: guess.label })).toBeVisible();
});
