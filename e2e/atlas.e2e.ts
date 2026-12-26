import { expect, test, type Locator, type Page } from "@playwright/test";
import { CONTENT, ROUTES, type Content } from "@/content";
import { getCountry } from "@/lib/game-data";
import { stored } from "./player";

const PHONES = [
  { width: 320, height: 568 },
  { width: 360, height: 660 },
  { width: 390, height: 664 },
];

/** The whole element is on screen, above the floating menu. */
async function expectClear(page: Page, t: Content, element: Locator, step: string) {
  await expect
    .poll(
      async () => {
        const menu = await page.getByRole("navigation", { name: t.menu.label }).boundingBox();
        const box = await element.boundingBox();
        return Boolean(menu && box && box.y >= 0 && box.y + box.height <= menu.y);
      },
      { message: step },
    )
    .toBe(true);
}

/** Touches Brazil on the globe as it opens. */
async function tapBrazil(page: Page) {
  const { x, y, width, height } = (await page.locator("main canvas").boundingBox())!;
  await page.touchscreen.tap(x + width * 0.3, y + height * 0.7);
}

for (const locale of ["pt", "en"] as const) {
  const t = CONTENT[locale];
  for (const { width, height } of PHONES) {
    test(`the atlas plays clear of the menu on a ${width}px phone (${locale})`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
      const page = await context.newPage();
      await page.addInitScript(() => {
        if (localStorage.getItem("geolarium:progress")) return;
        // Reviews due are asked first: the longest names, the hardest to fit.
        const keys = ["POL:flag", "ARG:flag", "VCT:flag", "VCT:location", "BIH:location", "PNG:location"];
        const cards = Object.fromEntries(keys.map((key) => [key, { box: 1, due: 0 }]));
        localStorage.setItem("geolarium:progress", JSON.stringify({ version: 1, daily: {}, cards }));
        // Already coloured in on an earlier visit, so the globe opens still.
        localStorage.setItem("geolarium:revealed", JSON.stringify(["POL", "ARG", "VCT", "BIH", "PNG"]));
      });
      await page.goto(ROUTES[locale].atlas);
      const globe = page.locator("main canvas");
      await expect(globe).toBeVisible();

      // Both actions are on the first screen, with nothing to scroll.
      const find = page.getByRole("button", { name: t.atlasPlay.find });
      await expectClear(page, t, page.getByRole("link", { name: t.atlas.cta(6) }), "practice");
      await expectClear(page, t, find, "find");

      await find.tap();
      for (let question = 1; question <= 3; question++) {
        const dontKnow = page.getByRole("button", { name: t.atlasPlay.dontKnow });
        await expectClear(page, t, dontKnow, `question ${question}`);
        await expectClear(page, t, globe, `globe of question ${question}`);
        if (question === 1) {
          // A miss on Brazil has the longest answer.
          await tapBrazil(page);
        } else await dontKnow.tap();
        const next = page.getByRole("button", { name: t.atlasPlay.nextFind });
        await expect(next).toBeFocused();
        await expectClear(page, t, next, `answer ${question}`);
        // The globe turns to the answer: its centre stays in view.
        const centre = async () => {
          const box = (await globe.boundingBox())!;
          return box.y + box.height / 2;
        };
        await expect.poll(centre).toBeGreaterThan(0);
        await next.tap();
      }

      await page.getByRole("button", { name: t.atlasPlay.close, exact: true }).tap();
      await expect(find).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

      // A country of the list: its flags, then the way out of the answer.
      const name = getCountry("VCT").name[locale];
      await page.locator("#atlas-list-learning button").filter({ hasText: name }).tap();
      const flags = page.getByRole("list", { name: t.atlasPlay.choicesLabel });
      await expectClear(page, t, flags, "flags");
      // The question takes the focus with its name, for a screen reader to say.
      await expect(page.getByRole("region", { name: `${name} · ${t.facets.flag}`, exact: true })).toBeFocused();
      await flags.locator('button:not(:has(img[src*="/vc."]))').first().tap();
      await expectClear(page, t, page.getByRole("button", { name: t.atlasPlay.close, exact: true }).last(), "flag answer");
      await context.close();
    });
  }
}

for (const { width, height } of PHONES) {
  test(`a tap on the globe opens a country without answering it on a ${width}px phone`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const t = CONTENT.pt;
    await page.goto(ROUTES.pt.atlas);
    await expect(page.locator("main canvas")).toBeVisible();
    // The flags come up right where the finger was.
    await tapBrazil(page);
    const flags = page.getByRole("list", { name: t.atlasPlay.choicesLabel });
    await expectClear(page, t, flags, "flags");
    await page.waitForTimeout(500);
    await expect(flags.getByRole("button", { pressed: true })).toHaveCount(0);
    expect(await stored(page, "geolarium:progress")).toBeNull();
    await context.close();
  });
}
