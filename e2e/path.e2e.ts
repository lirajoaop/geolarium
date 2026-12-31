import { expect, test, type Locator, type Page } from "@playwright/test";
import { CONTENT, ROUTES } from "@/content";
import { countryById } from "@/lib/game-data";

const t = CONTENT.pt;
const QUESTIONS = ["border:BRA", "language:por", "region:Oceania", "landlocked", "currency:EUR"];
const name = (id: string) => countryById.get(id)!.name.pt;

/** Opens the free climb on known questions, with the ones already answered. The save is written once, so a reload finds what the game left. */
async function openClimb(page: Page, answers: string[] = [], flown = answers.length) {
  await page.addInitScript((save) => {
    if (!localStorage.getItem("geolarium:path")) localStorage.setItem("geolarium:path", save);
  }, JSON.stringify({ prompts: QUESTIONS, answers, flown, recent: [] }));
  await page.goto(ROUTES.pt.pathFree);
}

const field = (page: Page) => page.getByRole("combobox", { name: t.path.answer.label });
const question = (page: Page, n: number) => page.getByText(t.path.progress(n, QUESTIONS.length));

async function answer(page: Page, id: string) {
  await field(page).fill(name(id));
  await page.getByRole("button", { name: t.path.answer.submit }).click();
}

/** Sends the balloon off and waits for what comes after. A flight can take seconds in a browser that draws the scene on the processor. */
async function goOn(button: Locator, next: Locator) {
  await expect(async () => {
    // The button rests for a moment after the result comes in, and leaves the screen once it is taken.
    if (await button.isVisible()) await button.click({ timeout: 5000 });
    await expect(next).toBeVisible({ timeout: 1500 });
  }).toPass();
}

/** Plays from the first question to the end, on whatever scene the browser can draw. */
async function playAll(page: Page) {
  await openClimb(page);
  await expect(question(page, 1)).toBeVisible();
  await answer(page, "GUY");
  await expect(page.getByRole("heading", { name: t.path.right(name("GUY"), t.path.bands[4]) })).toBeVisible();

  // The result is still there after a reload, and the balloon has not flown.
  await page.reload();
  const fly = page.getByRole("button", { name: t.path.fly("1.770") });
  await expect(fly).toBeVisible();
  await expect(page.getByText(t.path.metres("0"), { exact: true })).toBeVisible();
  await goOn(fly, question(page, 2));
  await expect(page.getByText(t.path.metres("1.770"), { exact: true })).toBeVisible();

  // A country is worth one answer in each climb.
  await answer(page, "GUY");
  await expect(page.getByText(t.path.answer.used(name("GUY")))).toBeVisible();

  for (const [i, id] of ["GNB", "TUV", "CHL", "BRA"].entries()) {
    await answer(page, id);
    const next = page.getByRole("button", { name: id === "CHL" || id === "BRA" ? t.path.goOn : /^Subir/ });
    await goOn(next, i === 3 ? page.getByText(t.path.over) : question(page, i + 3));
  }
  await expect(page.getByRole("heading", { name: t.path.passed(t.path.peaks.montBlanc) })).toBeVisible();
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(QUESTIONS.length);
  await page.getByRole("button", { name: t.path.again }).click();
  await expect(question(page, 1)).toBeVisible();
}

test("a climb goes from the first question to the end", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await playAll(page);
});

test("a browser that can't draw the scene shows the result on the drawn globe", async ({ page }) => {
  await onCanvas(page, "off");
  await openClimb(page, ["GUY"], 0);
  await expect(page.getByRole("img", { name: t.path.globeLabel(10) })).toBeVisible();
});

test("the scene opens in 3D, shows the result and says where the balloon is", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Only Chrome draws it without a graphics card in the time of a test.");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 320, height: 568 });
  await onCanvas(page, "any");
  await openClimb(page, ["GUY", "GNB"], 1);
  await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 60_000 });
  await expect(page.getByRole("application", { name: t.path.globeLabel(9) })).toBeVisible();
  await expect(page.getByText(t.path.metres("1.770"), { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

/** Takes the 3D away, or has it on a machine without a graphics card, with its frames counted as if they came on time. */
async function onCanvas(page: Page, webgl: "off" | "any") {
  await page.addInitScript((webgl) => {
    const original = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, kind: string, options?: object) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: object) {
      if (kind !== "webgl2") return original.call(this, kind, options);
      return webgl === "off" ? null : original.call(this, kind, { ...options, failIfMajorPerformanceCaveat: false });
    } as typeof HTMLCanvasElement.prototype.getContext;
    if (webgl === "off") return;
    const parameter = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (this: WebGL2RenderingContext, name: number) {
      const value = parameter.call(this, name);
      return typeof value === "string" ? "a graphics card" : value;
    };
    const next = window.requestAnimationFrame.bind(window);
    let now = performance.now();
    window.requestAnimationFrame = (draw) => next(() => draw((now += 16)));
  }, webgl);
}

test("a result opens on the band of the answer", async ({ page }) => {
  const band = (i: number) => page.getByRole("group", { name: t.path.bandsLabel }).getByRole("button", { name: new RegExp(`^${t.path.bands[i]}:`) });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openClimb(page, ["ARG"], 0);
  await expect(page.getByRole("heading", { name: t.path.right(name("ARG"), t.path.bands[0]) })).toBeVisible();
  await expect(band(0)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: name("ARG"), exact: true })).toBeVisible();

  // Another band read in this result doesn't stay open for the next one.
  await band(2).click();
  await expect(band(2)).toHaveAttribute("aria-pressed", "true");
  await goOn(page.getByRole("button", { name: /^Subir/ }), question(page, 2));
  await answer(page, "GNB");
  await expect(band(4)).toHaveAttribute("aria-pressed", "true");
});

test("a wrong answer says what the country has instead", async ({ page }) => {
  await openClimb(page, ["GUY"]);
  await answer(page, "ARG");
  await expect(page.getByRole("heading", { name: t.path.wrong(name("ARG")) })).toBeVisible();
  await expect(page.getByText(t.path.fact.language("guarani e espanhol"), { exact: false })).toBeVisible();
  // With no band of its own, it opens on the rarest, and every band can be read.
  await expect(page.getByRole("button", { name: new RegExp(`^${t.path.bands[4]}:`) })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: t.path.band(t.path.bands[0], 1) }).click();
  await expect(page.getByRole("button", { name: name("BRA"), exact: true })).toBeVisible();
});

for (const { width, height } of [{ width: 320, height: 568 }, { width: 360, height: 660 }, { width: 390, height: 664 }]) {
  test(`the climb fits a ${width}px phone`, async ({ browser }) => {
    for (const [answers, flown] of [[[], 0], [["GUY"], 0], [["GUY", "GNB", "TUV", "CHL", "BRA"], 5]] as [string[], number][]) {
      const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
      const page = await context.newPage();
      await openClimb(page, answers, flown);
      const action = !answers.length ? field(page) : flown ? page.getByRole("heading", { name: t.path.passed(t.path.peaks.montBlanc) }) : page.getByRole("button", { name: /^Subir/ });
      await expect(action).toBeInViewport({ ratio: flown || !answers.length ? 1 : 0.5 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await context.close();
    }
  });
}

test("above the phone keyboard only the question stays", async ({ browser }) => {
  // The page as Android's keyboard leaves it: much shorter than the screen.
  const context = await browser.newContext({ viewport: { width: 412, height: 470 }, screen: { width: 412, height: 915 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  const page = await context.newPage();
  await openClimb(page);
  const header = page.getByRole("banner");
  const title = page.getByRole("heading", { name: t.path.free.name });
  await expect(title).toBeVisible();
  await expect(page.getByText(t.path.blurbShort)).toBeVisible();

  await field(page).tap();
  for (const hidden of [header, title, page.getByText(t.path.altitude, { exact: true }), page.getByText(t.path.blurbShort)]) await expect(hidden).toBeHidden();
  await expect(question(page, 1).filter({ visible: true })).toHaveCount(1);

  // The suggestions take the place of the line under the field, which stays where it was.
  const place = await field(page).boundingBox();
  await field(page).fill("gui");
  await expect(page.getByRole("option").first()).toBeInViewport({ ratio: 1 });
  expect(await field(page).boundingBox()).toEqual(place);

  await field(page).blur();
  await expect(header).toBeVisible();
  await expect(title).toBeVisible();
  await context.close();
});

test("the free climb leads to the one of the day, before the first answer and at the end", async ({ page }) => {
  await openClimb(page);
  await page.getByRole("link", { name: t.path.free.toDaily }).click();
  await expect(page).toHaveURL(ROUTES.pt.path);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(t.path.name);
  await page.goBack();
  await page.evaluate((save) => localStorage.setItem("geolarium:path", save), JSON.stringify({ prompts: QUESTIONS, answers: ["GUY", "GNB", "TUV", "CHL", "BRA"], flown: 5, recent: [] }));
  await page.reload();
  await expect(page.getByRole("button", { name: t.path.again })).toBeVisible();
  await page.getByRole("link", { name: t.path.free.toDaily }).click();
  await expect(page).toHaveURL(ROUTES.pt.path);
});

for (const [locale, old] of [["pt", "/fora-da-rota"], ["en", "/en/off-the-beaten-path"]] as const) {
  test(`${old} leads for good to the new address, with its query`, async ({ page, request }) => {
    expect((await request.get(old, { maxRedirects: 0 })).status()).toBe(308);
    await page.goto(`${old}?from=link`);
    await expect(page).toHaveURL(`${ROUTES[locale].path}?from=link`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(CONTENT[locale].path.name);
  });
}
