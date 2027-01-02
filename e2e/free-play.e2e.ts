import { expect, type Locator, type Page } from "@playwright/test";
import { CONTENT, ROUTES } from "@/content";
import { FREE_MODES } from "@/engine/free-play";
import { GUESS_LIMIT } from "@/engine/overtime";
import { HINT_COST } from "@/engine/scoring";
import { expectPictureFollows, expectScaleInView, misses, nameOf, send, SIDEWAYS, touch } from "./challenge";
import { signedIn, store, stored, test } from "./player";

const t = CONTENT.pt;

const PHONES = [
  { width: 320, height: 568 },
  { width: 360, height: 660 },
  { width: 390, height: 664 },
];

/** Waits for the stage, which a slow machine draws after the field. */
const stageTop = (page: Page) =>
  page.locator("main canvas, main figure").first().evaluate((stage) => stage.getBoundingClientRect().top);

for (const mode of FREE_MODES) {
  for (const { width, height } of PHONES) {
    test(`free ${mode} fits the first screen of a ${width}px phone, and so does the next country`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
      const page = await context.newPage();
      await page.goto(ROUTES.pt.free);
      await page.getByRole("button", { name: t.modes[mode].name, exact: true }).tap();
      const field = page.getByRole("combobox", { name: t.guess.label });
      const submit = page.getByRole("button", { name: t.guess.submit });
      await expect(page.locator("main canvas, main figure")).toBeVisible();
      await expect(field).toBeInViewport({ ratio: 1 });
      await expect(submit).toBeInViewport({ ratio: 1 });

      const target = await page.evaluate(() => JSON.parse(sessionStorage.getItem("geolarium:free")!).round.target as string);
      await send(page, target);
      const next = page.getByRole("button", { name: t.free.next });
      await expect(next).toBeVisible();

      // The page glides back to the stage, with the country found in view.
      await expect.poll(() => stageTop(page)).toBeGreaterThanOrEqual(0);
      await expect.poll(() => stageTop(page)).toBeLessThanOrEqual(40);

      // The title just unlocked sits between the outcome and the buttons, over nothing.
      const notice = page.getByRole("status").filter({ hasText: t.profile.unlocked(1) });
      await expect(notice).toBeVisible();
      // Read at once, as the page can still be gliding.
      const parts = [page.getByRole("heading", { name: t.result.won }), notice, next];
      const [outcome, box, button] = await page.evaluate(
        (elements) => elements.map((element) => element!.getBoundingClientRect().toJSON() as DOMRect),
        await Promise.all(parts.map((part) => part.elementHandle())),
      );
      expect(box.top).toBeGreaterThanOrEqual(outcome.bottom);
      expect(box.bottom).toBeLessThanOrEqual(button.top);
      // The stamp of the win does not widen the page.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

      await page.getByRole("heading", { name: nameOf(target) }).last().scrollIntoViewIfNeeded();
      await next.tap();
      await expect(field).toBeInViewport({ ratio: 1 });
      await expect.poll(() => stageTop(page)).toBeGreaterThanOrEqual(0);
      await expect.poll(() => stageTop(page)).toBeLessThanOrEqual(40);
      await context.close();
    });
  }
}

test("on a phone on its side the stage stands beside the modes and the whole field", async ({ browser }) => {
  for (const [width, height] of [...SIDEWAYS, [750, 340]]) {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await page.goto(ROUTES.pt.free);
    const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
    // The tip about the page stands right after its title.
    const tip = (await page.getByRole("button", { name: t.hotcold.about }).boundingBox())!;
    expect(tip.x - (title.x + title.width)).toBeLessThan(16);
    for (const mode of FREE_MODES) {
      const button = page.getByRole("button", { name: t.modes[mode].name, exact: true });
      await button.tap();
      const stage = page.locator("main canvas, main figure");
      const field = page.getByRole("combobox", { name: t.guess.label });
      await expect(stage).toBeInViewport({ ratio: 1 });
      await expect(field).toBeInViewport({ ratio: 1 });
      const [stageBox, fieldBox, modeBox] = [(await stage.boundingBox())!, (await field.boundingBox())!, (await button.boundingBox())!];
      expect(fieldBox.x).toBeGreaterThan(stageBox.x + stageBox.width);
      expect(modeBox.x).toBeGreaterThan(stageBox.x + stageBox.width);
      expect(modeBox.y).toBeGreaterThan(title.y + title.height);
      expect(fieldBox.y).toBeGreaterThan(modeBox.y + modeBox.height);
      // Tall enough for the whole balloon over the globe.
      if (mode === "hotcold") expect(stageBox.height).toBeGreaterThanOrEqual(130);
    }
    await context.close();
  }
});

for (const mode of FREE_MODES) {
  test(`on a phone on its side free ${mode} keeps the stage in view after a guess and beside the end of the round`, async ({ browser }) => {
    for (const [width, height] of SIDEWAYS) {
      const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
      const page = await context.newPage();
      await page.goto(ROUTES.pt.free);
      await page.getByRole("button", { name: t.modes[mode].name, exact: true }).tap();
      const stage = page.locator("main canvas, main figure");
      await expect(stage).toBeVisible();
      const target = await page.evaluate(() => JSON.parse(sessionStorage.getItem("geolarium:free")!).round.target as string);
      const wrong = misses(target, 3);
      for (const id of wrong) {
        await send(page, id);
        await expect(page.getByRole("listitem").filter({ hasText: nameOf(id) })).toBeVisible();
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(stage).toBeInViewport({ ratio: 1 });
      if (mode === "hotcold") await expectScaleInView(page);
      await send(page, target);
      await expectPictureFollows(page, t.result.won, nameOf(target));
      await context.close();
    }
  });
}

test("with the keyboard up on a phone on its side, the stage stays beside the field and the suggestions", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 844, height: 200 }, screen: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto(ROUTES.pt.free);
  for (const mode of FREE_MODES) {
    await page.getByRole("button", { name: t.modes[mode].name, exact: true }).tap();
    const stage = page.locator("main canvas, main figure");
    const field = page.getByRole("combobox", { name: t.guess.label });
    await field.tap();
    await page.keyboard.type("Bra");
    await expect(page.getByRole("option").first()).toBeInViewport({ ratio: 1 });
    await expect(field).toBeInViewport({ ratio: 1 });
    await expect(stage).toBeInViewport({ ratio: 1 });
    const [stageBox, fieldBox] = [(await stage.boundingBox())!, (await field.boundingBox())!];
    expect(fieldBox.x).toBeGreaterThan(stageBox.x + stageBox.width);
    await field.blur();
  }
  await context.close();
});

test("the modes stay under the title of an upright phone whose keyboard leaves it wider than tall", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 300 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto(ROUTES.pt.free);
  const button = page.getByRole("button", { name: t.modes.flag.name, exact: true });
  await expect(button).toBeVisible();
  const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
  expect((await button.boundingBox())!.y).toBeGreaterThanOrEqual(title.y + title.height);
  await context.close();
});

test("the globe holds its zoom buttons on a phone on its side, with a hint taken", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 640, height: 360 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto(ROUTES.pt.free);
  const zoomOut = page.getByRole("button", { name: t.globe.zoomOut });
  const globe = page.locator("main canvas");
  const fits = () =>
    expect(async () => {
      const [stage, button] = [(await globe.boundingBox())!, (await zoomOut.boundingBox())!];
      expect(button.y + button.height).toBeLessThanOrEqual(stage.y + stage.height);
    }).toPass();
  await fits();
  await page.evaluate((guesses) => {
    const session = JSON.parse(sessionStorage.getItem("geolarium:free")!);
    session.round = { ...session.round, target: "BRA", guesses, hints: 1 };
    sessionStorage.setItem("geolarium:free", JSON.stringify(session));
  }, misses("BRA", GUESS_LIMIT.hotcold));
  await page.reload();
  await expect(page.getByText(t.overtime.title).first()).toBeAttached();
  await fits();
  await context.close();
});

test("the unlock notice stays once seen, and does not come back on another page", async ({ page }) => {
  await page.goto(ROUTES.pt.free);
  await expect(page.locator("main canvas")).toBeVisible();
  const target = await page.evaluate(() => JSON.parse(sessionStorage.getItem("geolarium:free")!).round.target as string);
  await send(page, target);
  const notice = page.getByRole("status").filter({ hasText: t.profile.unlocked(1) });
  await expect(notice).toBeVisible();
  await expect.poll(async () => (await stored(page, "geolarium:profile"))?.seen?.titles.length).toBe(1);
  await expect(notice).toBeVisible();

  await page.getByRole("link", { name: t.menu.lobby, exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.hero);
  await expect(notice).toBeHidden();
});

/**
 * Waits until the overtime actions take taps again after a move: they ignore them
 * for 600 ms, counted from when the phone has drawn it.
 */
const rested = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 700)))),
  );

/** Phones as Android's keyboard leaves them: the page much shorter than the screen. */
const TYPING = [
  { width: 360, height: 380, screen: 780 },
  { width: 320, height: 300, screen: 568 },
];

for (const mode of FREE_MODES) {
  for (const { width, height, screen } of TYPING) {
    test(`${mode} overtime plays above the keyboard of a ${width}px phone`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height }, screen: { width, height: screen }, isMobile: true, hasTouch: true });
      const page = await context.newPage();
      await page.goto(ROUTES.pt.free);
      await page.getByRole("button", { name: t.modes[mode].name, exact: true }).tap();
      const target = await page.evaluate(() => JSON.parse(sessionStorage.getItem("geolarium:free")!).round.target as string);
      const field = page.getByRole("combobox", { name: t.guess.label });
      await field.tap();
      const wrong = misses(target, GUESS_LIMIT[mode]);
      for (const id of wrong) await send(page, id);

      const hint = page.getByRole("button", { name: t.overtime.hintShort(HINT_COST) });
      const giveUp = page.getByRole("button", { name: t.overtime.giveUpShort, exact: true });
      await expect.poll(() => stageTop(page)).toBeCloseTo(8, -1);
      await expect(hint).toBeInViewport({ ratio: 1 });
      await expect(giveUp).toBeInViewport({ ratio: 1 });

      // The hint shows by the field, which keeps the keyboard, and the page stays still.
      const note = page.getByRole("status").filter({ hasText: `${t.overtime.hints.region}: ` });
      await rested(page);
      await touch(hint);
      await expect(note).toBeInViewport({ ratio: 1 });
      await expect(field).toBeFocused();
      await expect(giveUp).toBeInViewport({ ratio: 1 });
      expect(await stageTop(page)).toBeCloseTo(8, -1);

      // The suggestions take their place while typing.
      await page.keyboard.type("bra");
      await expect(page.getByRole("option").first()).toBeInViewport({ ratio: 1 });
      await expect(giveUp).toBeHidden();
      await field.fill("");

      await rested(page);
      await touch(giveUp);
      await expect(page.getByRole("heading", { name: t.result.lost })).toBeVisible();
      await expect(page.getByRole("button", { name: t.free.next })).toBeFocused();
      await expect.poll(() => stageTop(page)).toBeGreaterThanOrEqual(0);
      await expect.poll(() => stageTop(page)).toBeLessThanOrEqual(40);
      await context.close();
    });
  }
}

for (const mode of FREE_MODES) {
  test(`${mode} hints read in full on a phone, with the field and the actions in view`, async ({ browser }) => {
    // Nine languages and two currencies: only Zimbabwe and South Africa name more.
    const target = "NAM";
    const guesses = misses(target, GUESS_LIMIT[mode]);
    /** A phone with this much of the page in view, that many hints into the round. */
    async function open(height: number, hints: number) {
      const context = await browser.newContext({ viewport: { width: 360, height }, screen: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
      const page = await context.newPage();
      const session = { mode, round: { target, guesses, status: "playing", hints }, seed: 1, recent: [], played: 0, won: 0 };
      await page.addInitScript((saved) => sessionStorage.setItem("geolarium:free", saved), JSON.stringify(session));
      await page.goto(ROUTES.pt.free);
      return parts(page);
    }
    const parts = (page: Page) => ({
      page,
      field: page.getByRole("combobox", { name: t.guess.label }),
      hint: page.getByRole("button", { name: t.overtime.hintShort(HINT_COST) }),
      giveUp: page.getByRole("button", { name: t.overtime.giveUpShort, exact: true }),
      told: page.getByRole("status").locator("dl > div"),
    });

    const { page, hint, giveUp, told } = await open(660, 0);
    for (let taken = 1; taken <= 4; taken++) {
      await hint.tap();
      await expect(told).toHaveCount(taken);
      await rested(page);
    }
    for (const one of await told.all()) expect(await one.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(told.first()).toContainText(t.overtime.hints.region);
    // From the picture down, it all fits one screen.
    const top = (await page.locator("main figure, main canvas").first().boundingBox())!.y;
    const end = (await giveUp.boundingBox())!;
    expect(end.y + end.height - top).toBeLessThanOrEqual(660);
    await page.context().close();

    // Above the keyboard, only the latest, in full too.
    for (const taken of [2, 4]) {
      const typing = await open(380, taken);
      await typing.field.tap();
      await expect.poll(() => stageTop(typing.page)).toBeCloseTo(8, -1);
      for (const seen of [typing.told.last(), typing.field, typing.hint, typing.giveUp]) await expect(seen).toBeInViewport({ ratio: 1 });
      expect((await typing.told.first().boundingBox())!.width).toBeLessThanOrEqual(1);
      await typing.page.context().close();
    }
  });
}

test("a long list of guesses folds on a phone once the round is over, and only there", async ({ browser }) => {
  for (const [mode, width] of [["hotcold", 360], ["flag", 360], ["hotcold", 1200]] as const) {
    const context = await browser.newContext({ viewport: { width, height: 660 } });
    const page = await context.newPage();
    await page.goto(ROUTES.pt.free);
    await page.getByRole("button", { name: t.modes[mode].name, exact: true }).click();
    await expect(page.locator(mode === "flag" ? "main figure" : "main canvas")).toBeVisible();
    const target = await page.evaluate(() => JSON.parse(sessionStorage.getItem("geolarium:free")!).round.target as string);
    const rows = page.getByRole("main").getByRole("listitem").filter({ hasText: /km|✓|fronteira/ });
    const wrong = misses(target, 5);
    for (const [i, id] of wrong.entries()) {
      await send(page, id);
      await expect(rows).toHaveCount(i + 1);
      // Both modes tell the way to go in words; Flag only to screen readers, so its rows keep to one line.
      const row = rows.filter({ hasText: nameOf(id) });
      await expect(row).toHaveText(new RegExp(`${t.hotcold.head} (${Object.values(t.compass).join("|")})$`));
      if (mode === "flag") expect((await row.boundingBox())!.height).toBeLessThan(50);
    }
    await send(page, target);
    await expect(page.getByRole("heading", { name: t.result.won })).toBeVisible();

    // A finger needs more height than a line of text: the link answers just above its letters too.
    // All read at once: the page still slides to the result.
    const above = await page.getByRole("link", { name: t.fact.more }).evaluate((link) => {
      link.scrollIntoView({ block: "center", behavior: "instant" });
      const box = link.getBoundingClientRect();
      return document.elementFromPoint(box.x + 20, box.y - 8)?.textContent;
    });
    expect(above).toBe(t.fact.more);

    const all = page.getByRole("button", { name: t.result.allGuesses(6) });
    if (width < 896) {
      await expect(rows).toHaveCount(3);
      // Whichever way the list is sorted, the country found stays in view.
      await expect(rows.filter({ hasText: "✓" })).toBeVisible();
      await all.click();
      await expect(page.getByRole("button", { name: t.result.fewerGuesses, expanded: true })).toBeVisible();
    } else {
      await expect(all).toBeHidden();
    }
    await expect(rows).toHaveCount(6);
    await context.close();
  }
});

test("a double tap in overtime costs one move at most, and never the round", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 380 }, screen: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto(ROUTES.pt.free);
  await page.getByRole("button", { name: t.modes.flag.name, exact: true }).tap();
  await expect(page.locator("main figure")).toBeVisible();
  const round = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("geolarium:free")!).round as { target: string; hints: number; status: string });
  const wrong = misses((await round()).target, GUESS_LIMIT.flag);
  const field = page.getByRole("combobox", { name: t.guess.label });
  const giveUp = page.getByRole("button", { name: t.overtime.giveUpShort, exact: true });
  const hint = page.getByRole("button", { name: t.overtime.hintShort(HINT_COST) });
  await field.tap();
  for (const id of wrong.slice(0, -1)) await send(page, id);

  /** Two touches in a row on the same spot, where the first one finds `target`. */
  async function touchTwice(target: Locator, along = 0.5) {
    const { x, y, width, height } = (await target.boundingBox())!;
    for (let i = 0; i < 2; i++) await page.touchscreen.tap(x + width * along, y + height / 2);
  }

  // A suggestion taken, then the same country again, which is refused.
  for (const again of [false, true]) {
    await page.keyboard.type(nameOf(wrong.at(-1)!));
    await expect(page.getByRole("option")).toHaveCount(1);
    await expect.poll(() => stageTop(page)).toBeCloseTo(8, -1);
    await touchTwice(page.getByRole("option"));
    await expect(giveUp).toBeVisible();
    if (again) await expect(page.getByRole("alert").filter({ hasText: t.guess.repeated })).toBeVisible();
    await rested(page);
    expect(await round()).toMatchObject({ hints: 0, status: "playing" });
    await expect(field).toBeFocused();
  }

  // One hint at a time, down to the last one, whose button stays in its place.
  for (let taken = 1; taken <= 5; taken++) {
    await touchTwice(hint, 0.9);
    const once = { hints: Math.min(taken, 4), status: "playing" };
    await expect.poll(round).toMatchObject(once);
    await rested(page);
    expect(await round()).toMatchObject(once);
    await expect(page.getByRole("status").filter({ hasText: `${t.overtime.hints.region}: ` })).toBeVisible();
  }
  await context.close();
});

test("free play starts over when another account signs in from another tab, and goes on for the same one", async ({ browser, player, friend }) => {
  const page = await player.device(browser);
  const session = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("geolarium:free")!));
  await page.goto(ROUTES.pt.free);
  await expect.poll(async () => (await session())?.owner).toBe(player.id);
  const [first] = misses((await session()).round.target, 1);
  const row = page.getByRole("listitem").filter({ hasText: nameOf(first) });
  await send(page, first);
  await expect(row).toBeVisible();
  await page.reload();
  await expect(row).toBeVisible();

  const otherTab = await page.context().newPage();
  await otherTab.goto(ROUTES.pt.profile);
  await expect(otherTab.getByText(t.account.signedInAs(player.email))).toBeVisible();
  await store(otherTab, signedIn((await friend.signIn()).session));

  await expect(row).toHaveCount(0);
  expect(await session()).toMatchObject({ owner: friend.id, played: 0, round: { guesses: [], status: "playing" } });
});
