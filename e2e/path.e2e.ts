import { expect, test, type Locator, type Page } from "@playwright/test";
import { CONTENT, ROUTES } from "@/content";
import rarity from "@/data/rarity.json";
import { buildPrompts, drawable, SUMMIT_M } from "@/engine/prompts";
import type { Locale } from "@/engine/types";
import { countries, countryById } from "@/lib/game-data";
import { onCanvas } from "./canvas";
import { buttonRest } from "./rest";

const t = CONTENT.pt;
const QUESTIONS = ["border:BRA", "language:por", "region:Oceania", "landlocked", "currency:EUR"];
const name = (id: string) => countryById.get(id)!.name.pt;

/** Opens the free climb on known questions, with the ones already answered. The save is written once, so a reload finds what the game left. */
async function openClimb(page: Page, answers: string[] = [], flown = answers.length, prompts = QUESTIONS, locale: Locale = "pt") {
  await page.addInitScript((save) => {
    if (!localStorage.getItem("geolarium:path")) localStorage.setItem("geolarium:path", save);
  }, JSON.stringify({ prompts, answers, flown, recent: [] }));
  await page.goto(ROUTES[locale].pathFree);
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
  await expect(page.getByText(t.path.flat)).toBeHidden();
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

/** A question of each kind, and every one on a single fact, with a right answer: where there is one, a country with no land border, which has no neighbour to name. */
function rightOfEveryKind(): [asked: string, right: string][] {
  const found = new Map<string, [string, string]>();
  for (const { id, kind, answers } of drawable(buildPrompts(countries, rarity))) {
    const key = kind === "trait" ? id : kind;
    const alone = answers.find((a) => !countryById.get(a.id)!.borders.length);
    if (alone || !found.has(key)) found.set(key, [id, (alone ?? answers[0]).id]);
  }
  return [...found.values()];
}

test("a right answer to every kind of question shows its result", async ({ page }) => {
  await onCanvas(page, "off");
  await openClimb(page);
  await expect(question(page, 1)).toBeVisible();
  for (const [asked, right] of rightOfEveryKind()) {
    await page.evaluate((save) => localStorage.setItem("geolarium:path", save), JSON.stringify({ prompts: [asked, ...QUESTIONS.filter((id) => id !== asked)].slice(0, QUESTIONS.length), answers: [right], flown: 0, recent: [] }));
    await page.reload();
    await expect(page.getByRole("heading", { name: new RegExp(`^${name(right)}: `) }), asked).toBeVisible();
  }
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

for (const { width, height } of [{ width: 360, height: 660 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
  test(`the drawn balloon stands clear of the question at ${width}x${height}`, async ({ page }) => {
    await onCanvas(page, "off");
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openClimb(page);
    const balloon = page.locator("[data-balloon]");
    const card = page.locator("section", { has: field(page) });
    /** From the foot of the balloon to the card under it, which changes height with the question. */
    const gap = async () => {
      const box = (await balloon.boundingBox())!;
      return (await card.boundingBox())!.y - box.y - box.height;
    };
    await expect(balloon).toBeVisible();
    const ground = await gap();
    expect(ground).toBeGreaterThanOrEqual(0);

    // It rises with the height won.
    await answer(page, "GUY");
    await goOn(page.getByRole("button", { name: /^Subir/ }), question(page, 2));
    await expect.poll(gap).toBeGreaterThan(ground);
  });
}

/** Takes the result in and follows the drawn balloon, frame by frame, until the next question is in. Each frame is read at once. */
function watchFlight(page: Page) {
  return page.evaluate(
    (summit) =>
      new Promise<{ visible: boolean; flying: boolean; metres: number; meter: string }[]>((done) => {
        const card = document.querySelector<HTMLElement>("main section")!;
        const meter = document.querySelector("main p .tabular-nums")!;
        const frames: { visible: boolean; flying: boolean; metres: number; meter: string }[] = [];
        const read = () => {
          const balloon = document.querySelector("[data-balloon]")!;
          const box = balloon.getBoundingClientRect();
          const scale = balloon.parentElement!.getBoundingClientRect();
          // The foot of the scale is the ground; at the summit the middle of the balloon is at its top.
          const metres = ((scale.bottom - box.bottom) / (scale.height - box.height / 2)) * summit;
          const visible = box.height > 0 && box.top >= 0 && box.bottom <= window.innerHeight;
          frames.push({ visible, flying: card.inert, metres, meter: meter.textContent! });
          if (card.inert) requestAnimationFrame(read);
          else done(frames);
        };
        card.querySelector<HTMLElement>("button[aria-describedby]")!.click();
        requestAnimationFrame(read);
      }),
    SUMMIT_M,
  );
}

for (const { width, height } of [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 740, height: 360 }, { width: 1280, height: 720 }]) {
  test(`the drawn balloon climbs from the height it had at ${width}x${height}`, async ({ page }) => {
    await onCanvas(page, "off");
    await page.setViewportSize({ width, height });
    await openClimb(page, ["GUY", "GNB"], 1);
    await expect(page.getByRole("button", { name: t.path.fly("1.770") })).toBeVisible();
    await buttonRest(page);
    const frames = await watchFlight(page);
    const flight = frames.filter((frame) => frame.flying);
    expect(flight).not.toHaveLength(0);
    const [before, after] = [1770, 3540];
    expect(flight.every((frame) => frame.visible)).toBe(true);
    expect(flight[0].metres).toBeLessThan(before + 100);
    expect(flight[0].metres).toBeGreaterThan(before - 100);
    expect(flight.filter((frame) => frame.metres > before + 200 && frame.metres < after - 200).length).toBeGreaterThan(2);
    for (const [i, frame] of flight.slice(1).entries()) expect(frame.metres).toBeGreaterThanOrEqual(flight[i].metres - 20);
    expect(flight.at(-1)!.metres).toBeGreaterThan(after - 200);

    // The height is the old one until the balloon is there.
    expect(new Set(flight.map((frame) => frame.meter))).toEqual(new Set([t.path.metres("1.770")]));
    await expect(question(page, 3)).toBeVisible();
    await expect(page.getByText(t.path.metres("3.540"), { exact: true })).toBeVisible();
  });
}

test("the next question comes after a wrong answer, and after a flight the screen changed in", async ({ page }) => {
  await onCanvas(page, "off");
  await page.setViewportSize({ width: 375, height: 667 });
  await openClimb(page, ["ARG"], 0);
  const fly = page.getByRole("button", { name: /^Subir/ });
  await expect(fly).toBeFocused();
  await buttonRest(page);
  await page.keyboard.press("Enter");
  await expect(page.locator("main section")).toHaveJSProperty("inert", true);
  // Too low for the scale.
  await page.setViewportSize({ width: 375, height: 240 });
  await expect(question(page, 2)).toBeVisible();

  await page.setViewportSize({ width: 375, height: 667 });
  const ground = await page.getByText(/^\d+ m$/).textContent();
  await answer(page, "ARG");
  await expect(page.getByText(t.path.answer.used(name("ARG")))).toBeVisible();
  await answer(page, "PER");
  await goOn(page.getByRole("button", { name: t.path.goOn }), question(page, 3));
  await expect(page.getByText(ground!, { exact: true })).toBeVisible();
});

/** Whether the note about the 3D overlaps the scale, the balloon or a panel. All is read at once. */
const noteOverlaps = (page: Page) =>
  page.getByText(t.path.flat, { exact: true }).evaluate((note) => {
    const mine = note.getBoundingClientRect();
    const head = document.querySelector("main h1")!.parentElement!.parentElement!;
    const meter = document.querySelector("main p .tabular-nums")!.parentElement!;
    const around = [...document.querySelector("[data-balloon]")!.parentElement!.children, head, meter, document.querySelector("header")!, document.querySelector("main section")!];
    return around
      .map((element) => [element, element.getBoundingClientRect()] as const)
      .filter(([, box]) => box.width && mine.right > box.left && mine.left < box.right && mine.bottom > box.top && mine.top < box.bottom)
      .map(([element]) => element.textContent);
  });

for (const { width, height } of [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 740, height: 360 }, { width: 1024, height: 768 }, { width: 1280, height: 720 }]) {
  test(`the drawn climb says it goes without 3D at ${width}x${height}`, async ({ page }) => {
    await onCanvas(page, "off");
    await page.setViewportSize({ width, height });
    await openClimb(page);
    await expect(question(page, 1)).toBeVisible();
    await expect(page.getByText(t.path.flat)).toBeInViewport({ ratio: 1 });
    expect(await noteOverlaps(page)).toEqual([]);

    // At the summit, where the balloon is the closest to it.
    const save = { prompts: ["border:BRA", "language:por", "region:Oceania", "landlocked", "border:CHN"], answers: ["GUY", "STP", "MHL", "BWA", "BTN"], flown: 5, recent: [] };
    await page.evaluate((save) => localStorage.setItem("geolarium:path", save), JSON.stringify(save));
    await page.reload();
    await expect(page.getByText(t.path.metres("8.849"), { exact: true }).first()).toBeVisible();
    await expect(page.locator("[data-balloon]")).toBeVisible();
    await expect(page.getByText(t.path.flat)).toBeVisible();
    expect(await noteOverlaps(page)).toEqual([]);
  });
}

test("a climb begun anew in another tab takes the place of one in flight", async ({ page, context }) => {
  await onCanvas(page, "off");
  await openClimb(page, ["ARG"], 0);
  const other = await context.newPage();
  await other.goto(ROUTES.pt.atlas);
  const fly = page.getByRole("button", { name: /^Subir/ });
  await expect(fly).toBeFocused();
  await buttonRest(page);
  await page.keyboard.press("Enter");
  await expect(page.locator("main section")).toHaveJSProperty("inert", true);
  await other.evaluate((save) => localStorage.setItem("geolarium:path", save), JSON.stringify({ prompts: [...QUESTIONS].reverse(), answers: [], flown: 0, recent: [] }));
  await expect(question(page, 1)).toBeVisible();
  await expect(field(page)).toBeVisible();
  await answer(page, "DEU");
  await expect(fly).toBeVisible();
});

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

for (const { width, height, screen } of [{ width: 320, height: 568, screen: 568 }, { width: 320, height: 300, screen: 568 }, { width: 320, height: 260, screen: 568 }, { width: 375, height: 330, screen: 667 }]) {
  test(`the drawn balloon stays over the question with ${width}x${height} left of a phone`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height }, screen: { width, height: screen }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
    const page = await context.newPage();
    await onCanvas(page, "off");
    // A question of two lines.
    await openClimb(page, ["GNB"], 1, ["language:por", "currency:XAF", "region:Oceania", "landlocked", "currency:EUR"]);
    await field(page).tap();
    if (height < screen) await expect(page.getByRole("heading", { name: t.path.free.name })).toBeHidden();
    const expectFits = async (step: string) => {
      await expect(page.locator("[data-balloon]")).toBeInViewport({ ratio: 1 });
      // With reduced motion, the smaller type of the question comes a frame after the rest.
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight), step).toBeLessThanOrEqual(0);
      const { names, balloon, card, parts } = await page.evaluate(() => {
        const box = (element: Element) => {
          const { top, bottom, width, height } = element.getBoundingClientRect();
          return { top, bottom, shown: width > 0 && height > 0 };
        };
        const balloon = document.querySelector("[data-balloon]")!;
        return {
          // From the top down.
          names: [...balloon.parentElement!.querySelectorAll(":scope > :not([data-balloon]) > :last-child")].map(box).filter((name) => name.shown).reverse(),
          balloon: box(balloon),
          card: box(document.querySelector("main section")!),
          parts: [...document.querySelectorAll("main form input, main form [role=option], main form [role=alert]")].map(box).filter((part) => part.shown),
        };
      });
      expect(balloon.bottom, step).toBeLessThanOrEqual(card.top);
      for (const [i, name] of names.slice(1).entries()) expect(name.top, step).toBeGreaterThanOrEqual(names[i].bottom);
      for (const part of parts) expect(part.bottom, step).toBeLessThanOrEqual(height);
      return parts.length;
    };
    await expectFits("the question");
    await field(page).fill("gui");
    await expect(page.getByRole("option").first()).toBeVisible();
    expect(await expectFits("the suggestions")).toBeGreaterThan(1);
    await field(page).fill("xx");
    await page.getByRole("button", { name: t.path.answer.submit }).tap();
    await expect(page.getByText(t.guess.unknown)).toBeVisible();
    expect(await expectFits("a name not found")).toBe(2);
    await context.close();
  });
}

for (const { width, height } of [{ width: 320, height: 260 }, { width: 320, height: 351 }, { width: 375, height: 330 }, { width: 740, height: 190 }, { width: 915, height: 200 }]) {
  test(`the drawn balloon is whole near the summit with ${width}x${height} left above the keyboard`, async ({ browser }) => {
    const upright = width < 400;
    const context = await browser.newContext({ viewport: { width, height }, screen: upright ? { width, height: 667 } : { width, height: 412 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
    const page = await context.newPage();
    await onCanvas(page, "off");
    // As high as a question is still asked.
    await openClimb(page, ["GUY", "STP", "MHL", "BWA"]);
    await field(page).tap();
    await expect(page.getByRole("heading", { name: t.path.free.name })).toBeHidden();
    await expect(page.locator("[data-balloon]")).toBeInViewport({ ratio: 1 });
    await context.close();
  });
}

for (const { width, height, scrolls } of [{ width: 568, height: 170 }, { width: 568, height: 200 }, { width: 667, height: 190 }, { width: 740, height: 190 }, { width: 568, height: 140, scrolls: true }]) {
  test(`a phone on its side with ${width}x${height} left above the keyboard keeps the field and the whole balloon`, async ({ browser }) => {
    // On the ground and as high as a question is still asked.
    for (const answers of [[], ["GUY", "STP", "MHL", "BWA"]]) {
      const context = await browser.newContext({ viewport: { width, height }, screen: { width, height: 320 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
      const page = await context.newPage();
      await onCanvas(page, "off");
      // A question of two lines.
      const prompts = ["border:BRA", "language:por", "region:Oceania", "landlocked"];
      prompts.splice(answers.length, 0, "currency:XAF");
      await openClimb(page, answers, answers.length, prompts);
      await field(page).tap();
      await expect(page.getByRole("heading", { name: t.path.free.name })).toBeHidden();
      await field(page).fill("gui");
      await expect(page.getByRole("option").first()).toBeInViewport({ ratio: 1 });
      await expect(field(page)).toBeInViewport({ ratio: 1 });
      await expect(page.locator("[data-balloon]")).toBeInViewport({ ratio: 1 });
      if (!scrolls) {
        await expect(page.getByRole("heading", { level: 2 })).toBeInViewport({ ratio: 1 });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
      }
      await context.close();
    }
  });
}

test("every question fits a phone on its side before the keyboard is up, beside a scale with nothing over its names", async ({ browser }) => {
  // Questions of two and three lines in each language.
  for (const question of ["trait:outnumbers-neighbours", "higher:USA", "higher:COL"]) {
    // The first one has the way to the climb of the day under it, and the last one the balloon at its highest.
    for (const answers of [[], ["GUY"], ["GUY", "STP", "MHL", "BWA"]]) {
      for (const locale of ["pt", "en"] as const) {
        const context = await browser.newContext({ viewport: { width: 568, height: 320 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
        const page = await context.newPage();
        await onCanvas(page, "off");
        const prompts = ["border:BRA", "language:por", "region:Oceania", "landlocked"];
        prompts.splice(answers.length, 0, question);
        await openClimb(page, answers, answers.length, prompts, locale);
        const { path } = CONTENT[locale];
        for (const [width, height] of [[568, 320], [640, 360], [667, 375], [740, 360], [844, 390], [932, 430]]) {
          await page.setViewportSize({ width, height });
          const at = `${question} after ${answers.length}, ${locale}, ${width}x${height}`;
          await expect(page.getByRole("heading", { level: 2 }), at).toBeInViewport({ ratio: 1 });
          await expect(page.getByRole("heading", { level: 1 }), at).toBeInViewport({ ratio: 1 });
          await expect(page.getByRole("button", { name: path.answer.submit }), at).toBeInViewport({ ratio: 1 });
          await expect.poll(() => page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]), at).toEqual([width, height]);
          const covered = await page.evaluate(() => {
            const balloon = document.querySelector("[data-balloon]")!;
            const { left, top, bottom } = balloon.getBoundingClientRect();
            const names = [...balloon.parentElement!.querySelectorAll(":scope > :not([data-balloon])")].map((peak) => peak.getBoundingClientRect());
            return names.filter((name) => name.right > left && name.bottom > top && name.top < bottom).length;
          });
          expect(covered, at).toBe(0);
        }
        await context.close();
      }
    }
  }
});

test("on the narrowest phones on their side the rules give way to the height after the first answer", async ({ browser }) => {
  for (const [answers, rules] of [[[], true], [["GUY"], false]] as const) {
    const context = await browser.newContext({ viewport: { width: 568, height: 320 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
    const page = await context.newPage();
    await onCanvas(page, "off");
    await openClimb(page, [...answers]);
    await expect(question(page, answers.length + 1)).toBeVisible();
    const tip = page.getByRole("main").getByRole("button", { name: t.hotcold.about });
    const height = page.getByText(t.path.altitude, { exact: true }).locator("..");
    await expect(tip).toBeVisible({ visible: rules });
    // Still read aloud when it is not drawn.
    await expect(height).toHaveCSS("position", rules ? "absolute" : "static");
    await context.close();
  }
});

test("the rules open whole on a phone on its side", async ({ browser }) => {
  for (const locale of ["pt", "en"] as const) {
    for (const route of [ROUTES[locale].path, ROUTES[locale].pathFree]) {
      const context = await browser.newContext({ viewport: { width: 568, height: 320 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
      const page = await context.newPage();
      await onCanvas(page, "off");
      await page.goto(route);
      await page.getByRole("main").getByRole("button", { name: CONTENT[locale].hotcold.about }).click();
      for (const [width, height] of [[568, 320], [640, 360], [740, 360], [932, 430]]) {
        await page.setViewportSize({ width, height });
        const note = page.getByRole("note");
        await expect(note, `${route}, ${width}x${height}`).toBeInViewport({ ratio: 1 });
        // Over the card, not under it.
        expect(await note.evaluate((element) => {
          const { right, top } = element.getBoundingClientRect();
          return element.contains(document.elementFromPoint(right - 12, top + 20));
        })).toBe(true);
      }
      await context.close();
    }
  }
});

test("a wrong answer and the way on fit the smallest phone", async ({ browser }) => {
  for (const [question, wrong] of [["populous:AFG", "CAF"], ["border:BRA", "CHN"], ["larger:COD", "VCT"]]) {
    const context = await browser.newContext({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
    const page = await context.newPage();
    await onCanvas(page, "off");
    await openClimb(page, [wrong], 0, [question, ...QUESTIONS.slice(1)]);
    await expect(page.getByRole("heading", { name: t.path.wrong(name(wrong)) })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: t.path.goOn })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollHeight), question).toBe(568);
    await context.close();
  }
});

test("the longest reasons of a wrong answer fit phones of every height, in both languages", async ({ browser }) => {
  // The longest lists of languages and currencies, long names over long numbers, and questions and names of more than one line.
  for (const [question, wrong] of [["language:fra", "ZWE"], ["language:fra", "ZAF"], ["currency:XOF", "ZWE"], ["populous:BRA", "VCT"], ["populous:BRA", "MHL"], ["currency:XAF", "ARE"], ["border:FRA", "ARE"], ["higher:USA", "VCT"], ["higher:USA", "COD"], ["trait:outnumbers-neighbours", "CAF"], ["trait:three-languages", "COD"]]) {
    for (const locale of ["pt", "en"] as const) {
      const context = await browser.newContext({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
      const page = await context.newPage();
      await onCanvas(page, "off");
      await openClimb(page, [wrong], 0, [question, ...QUESTIONS.slice(1)], locale);
      const { path } = CONTENT[locale];
      // The smallest, each side of where the question comes into view, two common ones, and the first with room for the whole card, on a phone and on wider screens.
      for (const [width, height] of [[320, 568], [320, 608], [320, 609], [360, 640], [375, 667], [320, 769], [560, 705], [768, 705]]) {
        await page.setViewportSize({ width, height });
        await expect(page.getByRole("heading", { name: path.wrong(countryById.get(wrong)!.name[locale]) })).toBeInViewport({ ratio: 1 });
        await expect(page.getByRole("button", { name: path.goOn })).toBeInViewport({ ratio: 1 });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight), `${wrong} in ${question}, ${locale}, ${width}x${height}`).toBe(height);
      }
      await context.close();
    }
  }
});

for (const { width, height } of [{ width: 568, height: 320 }, { width: 640, height: 360 }, { width: 667, height: 375 }, { width: 740, height: 360 }, { width: 844, height: 390 }, { width: 932, height: 430 }]) {
  test(`every result fits a phone on its side at ${width}x${height}, beside its globe`, async ({ browser }) => {
    // The longest reasons, names and questions of each language, and right answers with their height to win.
    for (const [question, answered] of [["language:ara", "BIH"], ["language:ara", "COD"], ["language:fra", "ZWE"], ["currency:XAF", "ARE"], ["larger:COL", "VCT"], ["populous:AFG", "ATG"], ["border:BRA", "GUY"], ["island", "VCT"]]) {
      for (const locale of ["pt", "en"] as const) {
        const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
        const page = await context.newPage();
        await onCanvas(page, "off");
        await openClimb(page, [answered], 0, [question, ...QUESTIONS.filter((id) => id !== question)].slice(0, QUESTIONS.length), locale);
        const at = `${answered} in ${question}, ${locale}`;
        const card = page.locator("main section");
        await expect(card.getByRole("heading"), at).toBeInViewport({ ratio: 1 });
        await expect(card.locator("button[aria-describedby]"), at).toBeInViewport({ ratio: 1 });
        // The question too, where the phone has the height for it.
        await expect(card.getByRole("paragraph").first(), at).toHaveCSS("position", height < 360 ? "absolute" : "static");
        const { page: size, buttons, globe, card: panel, over } = await page.evaluate(() => {
          const { scrollWidth, scrollHeight } = document.documentElement;
          const card = document.querySelector("main section")!;
          const go = card.querySelector("button[aria-describedby]")!;
          const { left, top, width, height } = go.getBoundingClientRect();
          return {
            page: [scrollWidth, scrollHeight],
            buttons: [...card.querySelectorAll("button")].map((button) => button.getBoundingClientRect().height),
            globe: document.querySelector("main [role=status]")!.parentElement!.getBoundingClientRect().toJSON(),
            card: card.getBoundingClientRect().toJSON(),
            over: [0.1, 0.5, 0.9].some((x) => [0.1, 0.5, 0.9].some((y) => !go.contains(document.elementFromPoint(left + width * x, top + height * y)))),
          };
        });
        expect(size, at).toEqual([width, height]);
        expect(Math.min(...buttons), at).toBeGreaterThanOrEqual(44);
        expect(over, at).toBe(false);
        expect(globe.height, at).toBeGreaterThanOrEqual(160);
        expect(globe.right, at).toBeLessThanOrEqual(panel.left);
        await context.close();
      }
    }
  });
}

test("on a phone on its side only the band being read has its name, with room for it", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 568, height: 320 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  const page = await context.newPage();
  await onCanvas(page, "off");
  await openClimb(page, ["GUY"], 0);
  for (const [i, band] of t.path.bands.entries()) {
    await page.getByRole("button", { name: t.path.band(band, 2), exact: true }).tap();
    for (const other of t.path.bands) await expect(page.getByText(other, { exact: true }).filter({ visible: true }), other).toHaveCount(other === band ? 1 : 0);
    // With reduced motion, its width comes a frame later.
    await expect.poll(() => page.getByRole("group", { name: t.path.bandsLabel }).getByRole("button").nth(i).evaluate((button) => button.scrollWidth - button.clientWidth), band).toBeLessThanOrEqual(0);
  }
  await context.close();
});

test("on a phone on its side the title and a height of thousands of metres stay in their lines over the globe", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 568, height: 320 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  const page = await context.newPage();
  await onCanvas(page, "off");
  await openClimb(page, ["GUY", "GNB", "TUV"], 2);
  await expect(page.getByText(t.path.metres("3.540"), { exact: true })).toBeVisible();
  for (const text of [t.path.free.name, t.path.progress(3, QUESTIONS.length), t.path.metres("3.540")]) {
    const lines = await page.getByText(text, { exact: true }).evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return new Set([...range.getClientRects()].map((line) => line.top)).size;
    });
    expect(lines, text).toBe(1);
  }
  await context.close();
});

test("a long list of languages is cut short only to the eye, and only on a low phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openClimb(page, ["ZAF"], 0, ["language:fra", ...QUESTIONS.slice(1)]);
  const whole = page.getByText(t.path.fact.language("africâner, inglês, ndebele do sul, soto setentrional, soto do sul, suázi, tswana, tsonga, venda, xhosa e zulu"));
  const brief = page.getByText(t.path.fact.language("africâner, inglês, ndebele do sul e mais 8"));
  const asked = page.getByText(t.path.ask.language(t.path.languages.fra));
  await expect(brief).toBeInViewport({ ratio: 1 });
  await expect(brief).toHaveAttribute("aria-hidden", "true");
  await expect(whole).toHaveCSS("position", "absolute");
  await expect(whole).not.toHaveAttribute("aria-hidden");
  await expect(asked).toHaveCSS("position", "absolute");

  // With a little more height, the question comes back over its result.
  await page.setViewportSize({ width: 360, height: 640 });
  await expect(asked).toHaveCSS("position", "static");
  await expect(asked).toBeInViewport({ ratio: 1 });
  await expect(brief).toBeInViewport({ ratio: 1 });

  // Room for the whole list.
  for (const [width, height] of [[768, 720], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await expect(brief).toBeHidden();
    await expect(whole).toBeInViewport({ ratio: 1 });
  }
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
