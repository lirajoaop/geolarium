import { expect, test, type Locator, type Page } from "@playwright/test";
import { CONTENT, ROUTES, type Content } from "@/content";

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

for (const locale of ["pt", "en"] as const) {
  const t = CONTENT[locale];
  for (const { width, height } of PHONES) {
    test(`the atlas plays clear of the menu on a ${width}px phone (${locale})`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
      const page = await context.newPage();
      await page.addInitScript(() => {
        if (localStorage.getItem("geolarium:progress")) return;
        // Reviews due are asked first: the longest names, the hardest to fit.
        const keys = ["POL:flag", "ARG:flag", "BRA:flag", "VCT:location", "BIH:location", "PNG:location"];
        const cards = Object.fromEntries(keys.map((key) => [key, { box: 1, due: 0 }]));
        localStorage.setItem("geolarium:progress", JSON.stringify({ version: 1, daily: {}, cards }));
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
          // The globe opens with the Sahara below its centre: a tap there is a miss, with the longest answer.
          const { width: w, height: h } = (await globe.boundingBox())!;
          await globe.tap({ position: { x: w * 0.5, y: h * 0.7 } });
        } else await dontKnow.tap();
        const next = page.getByRole("button", { name: t.atlasPlay.nextFind });
        // A tap on the globe takes the focus with it.
        if (question > 1) await expect(next).toBeFocused();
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
      await page.locator("#atlas-list-learning button").first().tap();
      const flags = page.getByRole("list", { name: t.atlasPlay.choicesLabel });
      await expectClear(page, t, flags, "flags");
      await flags.getByRole("button").first().tap();
      await expectClear(page, t, page.getByRole("button", { name: t.atlasPlay.close, exact: true }).last(), "flag answer");
      await context.close();
    });
  }
}
