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

test("a globe that fails to download can be tried again", async ({ page }) => {
  const { crash, guess } = CONTENT.pt;
  // The globe's code comes after the page: from here on, no script arrives.
  await page.goto(ROUTES.pt.free);
  await expect(page.getByRole("combobox", { name: guess.label })).toBeVisible();
  const loaded = new Set(await page.evaluate(() => [...document.querySelectorAll("script[src]")].map((s) => (s as HTMLScriptElement).src)));
  const inHtml = new Set([...(await (await page.request.get(ROUTES.pt.free)).text()).matchAll(/\/_next\/static\/chunks\/[^"\\]+\.js/g)].map(([path]) => path));
  const late = [...loaded].filter((src) => !inHtml.has(new URL(src).pathname));
  expect(late.length).toBeGreaterThan(0);

  const context = await page.context().browser()!.newContext();
  const fresh = await context.newPage();
  await fresh.route((url) => late.includes(url.href), (route) => route.abort());
  await fresh.goto(page.url());
  await expect(fresh.getByRole("alert").filter({ hasText: crash.title })).toBeVisible();
  await fresh.unrouteAll();
  await fresh.getByRole("button", { name: crash.retry }).click();
  await expect(fresh.locator("main canvas")).toBeVisible();
  await expect(fresh.getByRole("alert").filter({ hasText: crash.title })).toBeHidden();
  await context.close();
});

test("a home page that fails to open can be left for a new one", async ({ page }) => {
  const { crash, lost, hero } = CONTENT.pt;
  // The first load cannot format the date of the day.
  await page.addInitScript(() => {
    if (sessionStorage.getItem("opened")) return;
    sessionStorage.setItem("opened", "yes");
    Object.defineProperty(Intl, "DateTimeFormat", {
      value: function () {
        throw new Error("No dates here");
      },
    });
  });
  await page.goto(ROUTES.pt.lobby);
  await expect(page.getByRole("alert").filter({ hasText: crash.title })).toBeVisible();
  await page.getByRole("link", { name: lost.home }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(hero);
});
