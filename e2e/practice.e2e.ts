import { expect, test, type Page } from "@playwright/test";
import { CONTENT, ROUTES } from "@/content";

const t = CONTENT.pt;

/** The picture from its top edge and the whole form are on screen, with nothing to scroll. */
async function expectFits(page: Page, step: string) {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const picture = document.querySelector("main figure")!.getBoundingClientRect();
          const form = document.querySelector("main form")!.getBoundingClientRect();
          return picture.top >= 0 && picture.bottom <= form.top && form.bottom <= window.innerHeight;
        }),
      { message: step },
    )
    .toBe(true);
}

test("practice fits above the phone keyboard, from question to question", async ({ browser }) => {
  // A touch phone with the page as Android's keyboard leaves it: much shorter than the screen.
  const context = await browser.newContext({
    viewport: { width: 360, height: 411 },
    screen: { width: 360, height: 780 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    if (localStorage.getItem("geolarium:progress")) return;
    const cards = Object.fromEntries(["POL", "ARG"].map((id) => [`${id}:flag`, { box: 1, due: 0 }]));
    localStorage.setItem("geolarium:progress", JSON.stringify({ version: 1, daily: {}, cards }));
  });
  await page.goto(ROUTES.pt.practice);

  const field = page.getByRole("combobox", { name: t.guess.label });
  const dontKnow = page.getByRole("button", { name: t.practice.dontKnow });
  await field.tap();
  await expectFits(page, "question");

  // The suggestions take the place of "I don't know" instead of covering it.
  await field.fill("gui");
  await expect(page.getByRole("option")).toHaveCount(3);
  await expect(dontKnow).toBeHidden();
  await expectFits(page, "suggestions");
  await field.fill("");
  await expect(dontKnow).toBeVisible();

  const flag = await page.locator("main figure img").getAttribute("src");
  await field.fill(flag!.includes("pl") ? "Polo" : "Argen");
  await page.getByRole("option").tap();
  await expect(page.getByRole("alert").filter({ hasText: t.practice.right })).toBeVisible();
  await expect(field).toBeFocused();
  await expectFits(page, "right answer");
  // The title it unlocked waits for the end of the session.
  const notice = page.getByRole("button", { name: t.profile.dismiss });
  await expect(notice).toHaveCount(0);

  await page.getByRole("button", { name: t.practice.next }).tap();
  await expect(dontKnow).toBeVisible();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await expectFits(page, "next question");
  await expect(notice).toHaveCount(0);

  await dontKnow.tap();
  await page.getByRole("button", { name: t.practice.finish }).tap();
  await expect(page.getByRole("heading", { name: t.practice.doneTitle })).toBeVisible();
  await expect(notice).toBeVisible();
  await context.close();
});

test("on a wide phone on its side the page rests with the next question in reach after a miss", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 915, height: 412 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const cards = Object.fromEntries(["POL", "ARG"].map((id) => [`${id}:flag`, { box: 1, due: 0 }]));
    localStorage.setItem("geolarium:progress", JSON.stringify({ version: 1, daily: {}, cards }));
  });
  await page.goto(ROUTES.pt.practice);
  await page.getByRole("button", { name: t.practice.dontKnow }).tap();
  const next = page.getByRole("button", { name: t.practice.next });
  await expect(next).toBeInViewport({ ratio: 1 });
  // Longer than the page takes to check its place again.
  await page.waitForTimeout(1500);
  const before = await page.evaluate(() => window.scrollY);
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  await expect(next).toBeInViewport({ ratio: 1 });
  await context.close();
});
