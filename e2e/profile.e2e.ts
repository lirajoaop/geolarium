import { expect, test } from "@playwright/test";
import { CONTENT, ROUTES } from "@/content";

for (const locale of ["pt", "en"] as const) {
  test(`the profile is one click away, and keeps the nickname (${locale})`, async ({ page }) => {
    const t = CONTENT[locale];
    await page.goto(ROUTES[locale].hotcold);
    await page.getByRole("banner").getByRole("link", { name: t.profile.name }).click();
    await expect(page).toHaveURL(ROUTES[locale].profile);

    await page.getByRole("button", { name: t.profile.chooseNickname }).click();
    await page.getByLabel(t.profile.nickname, { exact: true }).fill("a");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: t.profile.nicknameRefused(2, 20) })).toBeVisible();
    await page.getByLabel(t.profile.nickname, { exact: true }).fill("  Ana   Lima ");
    await page.keyboard.press("Enter");
    await expect(page.getByText("Ana Lima")).toBeVisible();
    await expect(page.getByRole("button", { name: t.profile.editNickname })).toBeFocused();

    await page.goto(ROUTES[locale].lobby);
    const card = page.getByRole("main").getByRole("link", { name: t.profile.name });
    await expect(card).toContainText("Ana Lima");
    await card.click();
    await expect(page).toHaveURL(ROUTES[locale].profile);
  });
}

test("the header fits the narrowest phones", async ({ page }) => {
  for (const width of [320, 352, 375]) {
    await page.setViewportSize({ width, height: 700 });
    for (const locale of ["pt", "en"] as const) {
      await page.goto(ROUTES[locale].profile);
      await expect(page.getByRole("button", { name: CONTENT[locale].profile.chooseNickname })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.goto(ROUTES[locale].signin);
      await expect(page.getByLabel(CONTENT[locale].account.email)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
  }
});
