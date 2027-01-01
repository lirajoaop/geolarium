import { expect, type Browser, type Page } from "@playwright/test";
import { CONTENT, ROUTES } from "@/content";
import rarity from "@/data/rarity.json";
import { dailyPrompts } from "@/engine/path-daily";
import { isDayOver, type PathDay, type PathDays } from "@/engine/path-days";
import { buildPrompts } from "@/engine/prompts";
import { countries } from "@/lib/game-data";
import { nameOf, today } from "./challenge";
import { admin, signedIn, store, stored, test, type Player } from "./player";

const t = CONTENT.pt;
const g = t.groups;
const prompts = buildPrompts(countries, rarity);

/** Five of the rarest answers of today, no country twice: an earlier question leaves a later one the only one it has. */
function rarest([asked, ...rest] = dailyPrompts(prompts, today()), used: string[] = []): string[] {
  if (!asked) return used;
  for (const { id, band } of [...asked.answers].reverse()) {
    if (band < 5) break;
    const all = used.includes(id) ? [] : rarest(rest, [...used, id]);
    if (all.length) return all;
  }
  return [];
}

/** A country that is no answer to question `n` of today, nor one of `used`. */
function wrongFor(n: number, used: string[]): string {
  const { answers } = dailyPrompts(prompts, today())[n];
  return countries.find((c) => !used.includes(c.id) && !answers.some((a) => a.id === c.id))!.id;
}

const isClimb = (url: URL) => url.pathname === "/v1/daily/climb";
const question = (page: Page, n: number) => page.getByText(t.path.progress(n, 5), { exact: true });
const climbOf = async (page: Page): Promise<PathDay | undefined> => (await stored(page, "geolarium:climb-daily") as PathDays | null)?.days[today()];

/** The player's browser, with no flights to wait for. */
async function deviceOf(player: Player, browser: Browser, nickname?: string): Promise<Page> {
  const profile = nickname && { "geolarium:profile": { nickname, gender: "neutral", title: null, seen: null } };
  const page = await player.device(browser, profile || {});
  await page.emulateMedia({ reducedMotion: "reduce" });
  return page;
}

async function give(page: Page, id: string) {
  await page.getByRole("combobox", { name: t.path.answer.label }).fill(nameOf(id));
  await page.getByRole("button", { name: t.path.answer.submit }).click();
  await expect(page.getByRole("button", { name: /^(Subir|Continuar)/ })).toBeVisible();
}

/** Takes the result in and waits for the next question, or for the end. */
async function goOn(page: Page, answered: number) {
  const button = page.getByRole("button", { name: /^(Subir|Continuar)/ });
  await expect(async () => {
    // The button rests for a moment after the result comes in.
    if (await button.isVisible()) await button.click({ timeout: 5000 });
    await expect(answered === 5 ? page.getByText(t.path.over) : question(page, answered + 1)).toBeVisible({ timeout: 1500 });
  }).toPass();
}

/** Answers the questions from `first` on with these countries. */
async function climb(page: Page, answers: string[], first = 1) {
  for (const [i, id] of answers.entries()) {
    await give(page, id);
    await goOn(page, first + i);
  }
}

/** Waits for the history of the account to have this many climbs. */
const historyHas = (player: Player, count: number) =>
  expect(async () => {
    const { data } = await (await player.signIn()).client.rpc("pull_progress", { since: null });
    expect(data.climbs.total).toBe(count);
  }).toPass();

test("a climb goes on in another device, and its history follows the account", async ({ browser, player }) => {
  const answers = rarest();
  const phone = await deviceOf(player, browser);
  await phone.goto(ROUTES.pt.path);
  await expect(phone.getByText(g.counts)).toBeVisible();
  await climb(phone, answers.slice(0, 2));

  const laptop = await deviceOf(player, browser);
  await laptop.goto(ROUTES.pt.path);
  await expect(question(laptop, 3)).toBeVisible();
  expect((await climbOf(laptop))?.answers).toEqual(answers.slice(0, 2));
  await climb(laptop, answers.slice(2), 3);
  await expect(laptop.getByRole("heading", { name: t.path.summit })).toBeVisible();
  await historyHas(player, 1);

  // The first device learns that it is over by opening any page, and a new one knows it in the lobby.
  await phone.goto(ROUTES.pt.lobby);
  const tablet = await deviceOf(player, browser);
  await tablet.goto(ROUTES.pt.lobby);
  for (const page of [phone, tablet]) {
    await expect(page.getByRole("main").getByText(t.path.metres("8.849"))).toBeVisible();
    expect(await climbOf(page)).toMatchObject({ answers, bands: [5, 5, 5, 5, 5], flown: 5 });
  }
});

test("of two devices answering the same question, the first one is kept on both", async ({ browser, player }) => {
  const answers = rarest();
  const phone = await deviceOf(player, browser);
  const laptop = await deviceOf(player, browser);
  for (const page of [phone, laptop]) {
    const read = page.waitForResponse((response) => isClimb(new URL(response.url())));
    await page.goto(ROUTES.pt.path);
    await read;
  }
  await climb(phone, answers.slice(0, 1));
  // The laptop shows its own result at once, then the server says the question was answered.
  await laptop.route(isClimb, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  const other = wrongFor(0, answers);
  await give(laptop, other);
  expect((await climbOf(laptop))?.answers).toEqual([other]);
  await expect(question(laptop, 2)).toBeVisible();
  expect((await climbOf(laptop))?.answers).toEqual(answers.slice(0, 1));
  await climb(laptop, answers.slice(1, 2), 2);
  await phone.reload();
  await expect(question(phone, 3)).toBeVisible();
});

test("with the server out of reach the climb is played to the end, and sent once it is back", async ({ browser, player }) => {
  const answers = rarest();
  const page = await deviceOf(player, browser);
  const read = page.waitForResponse((response) => isClimb(new URL(response.url())));
  await page.goto(ROUTES.pt.path);
  await read;
  await climb(page, answers.slice(0, 1));
  await page.route(isClimb, (route) => route.abort());
  await climb(page, answers.slice(1), 2);
  await expect(page.getByRole("heading", { name: t.path.summit })).toBeVisible();
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);

  await page.unroute(isClimb);
  const last = page.waitForResponse(async (response) => isClimb(new URL(response.url())) && (await response.json()).answers.length === 5);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  // Begun with the server and sent in order, it still counts.
  expect(await (await last).json()).toMatchObject({ answers, bands: [5, 5, 5, 5, 5], unranked: false });
});

test.describe("a server on a newer version than the page", () => {
  /** Puts a question this version lacks in place of the first one. */
  const unknown = (prompts: string[], id = "relief:BRA") => [id, ...prompts.slice(1)];
  const serveUnknown = (page: Page) =>
    page.route(isClimb, async (route) => {
      const response = await route.fetch();
      const climb = await response.json();
      await route.fulfill({ response, json: { ...climb, prompts: unknown(climb.prompts) } });
    });
  const reload = (page: Page) => page.getByRole("button", { name: t.path.outdated.reload });

  test("has the page ask for the reload, once for each climb it can't read", async ({ browser, player }) => {
    const page = await deviceOf(player, browser);
    const sent: string[] = [];
    page.on("request", (request) => isClimb(new URL(request.url())) && sent.push(request.method()));
    await serveUnknown(page);
    // The climb saved here is another one this version can't read.
    await page.goto(ROUTES.pt.atlas);
    const saved = unknown(dailyPrompts(prompts, today()).map((p) => p.id), "relief:ARG");
    await store(page, { "geolarium:climb-daily": { version: 1, days: { [today()]: { prompts: saved, answers: ["BRA"], bands: [5], flown: 1 } } } });
    await page.goto(ROUTES.pt.path);
    for (let times = 0; times < 2; times++) {
      await expect(reload(page)).toBeVisible();
      await expect(page.getByRole("combobox")).toHaveCount(0);
      const read = page.waitForResponse((response) => isClimb(new URL(response.url())));
      await reload(page).click();
      await read;
    }

    // The page just loaded is as new as there is, so the game goes on with its own questions, and sends none of them.
    await expect(question(page, 1)).toBeVisible();
    const answers = rarest().slice(0, 1);
    await climb(page, answers);
    await expect(reload(page)).toHaveCount(0);
    expect((await climbOf(page))?.answers).toEqual(answers);
    expect(new Set(sent)).toEqual(new Set(["GET"]));
  });

  test("still has it ask after a walk through the site", async ({ browser, player }) => {
    const page = await deviceOf(player, browser);
    await serveUnknown(page);
    await page.goto(ROUTES.pt.path);
    await expect(reload(page)).toBeVisible();
    // More pages than Next.js keeps as they were.
    for (const route of [ROUTES.pt.lobby, ROUTES.pt.atlas, ROUTES.pt.profile, ROUTES.pt.hotcold, ROUTES.pt.flag, ROUTES.pt.path]) {
      await page.evaluate((path) => (window as unknown as { next: { router: { push: (path: string) => void } } }).next.router.push(path), route);
      await expect(page).toHaveURL(route);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    }
    await expect(reload(page)).toBeVisible();
    await expect(page.getByRole("combobox")).toHaveCount(0);
  });
});

test("a last answer that did not get through goes up from the next page opened", async ({ browser, player }) => {
  const answers = rarest();
  const page = await deviceOf(player, browser);
  await page.goto(ROUTES.pt.path);
  await climb(page, answers.slice(0, 4));
  await page.route(isClimb, (route) => route.abort());
  await climb(page, answers.slice(4), 5);
  await expect(page.getByRole("heading", { name: t.path.summit })).toBeVisible();

  // The lobby knows nothing of the questions, and sends it all the same.
  await page.unroute(isClimb);
  const last = page.waitForResponse((response) => isClimb(new URL(response.url())) && response.request().method() === "POST");
  await page.goto(ROUTES.pt.lobby);
  expect(await (await last).json()).toMatchObject({ answers, bands: [5, 5, 5, 5, 5], unranked: false });
  await historyHas(player, 1);
});

test("a climb finished out of reach gives way to the one another device went on with", async ({ browser, player }) => {
  const answers = rarest();
  const phone = await deviceOf(player, browser);
  await phone.goto(ROUTES.pt.path);
  await climb(phone, answers.slice(0, 3));
  await phone.route(isClimb, (route) => route.abort());
  await climb(phone, answers.slice(3), 4);
  await expect(phone.getByRole("heading", { name: t.path.summit })).toBeVisible();

  const laptop = await deviceOf(player, browser);
  await laptop.goto(ROUTES.pt.path);
  await expect(question(laptop, 4)).toBeVisible();
  const other = wrongFor(3, answers);
  await climb(laptop, [other], 4);

  await phone.unroute(isClimb);
  await phone.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(question(phone, 5)).toBeVisible();
  await climb(phone, answers.slice(4), 5);
  await historyHas(player, 1);
  for (const page of [phone, laptop]) {
    for (const path of [ROUTES.pt.lobby, ROUTES.pt.path]) {
      await page.goto(path);
      await expect(page.getByText(t.path.metres("7.079")).filter({ visible: true }).first()).toBeVisible();
    }
    expect((await climbOf(page))?.answers).toEqual([...answers.slice(0, 3), other, answers[4]]);
  }
});

test("signed out, the climb asks the server for nothing, and says how to count", async ({ page, player }) => {
  const asked: string[] = [];
  page.on("request", (request) => isClimb(new URL(request.url())) && asked.push(request.method()));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(ROUTES.pt.path);
  await expect(page.getByRole("link", { name: g.signInToCount })).toBeInViewport({ ratio: 1 });
  await climb(page, rarest().slice(0, 1));
  await expect(page.getByRole("link", { name: g.signInToCount })).toHaveCount(0);
  await page.reload();
  await expect(question(page, 2)).toBeVisible();
  expect(asked).toEqual([]);

  // Signing in brings the climb along, out of the ranking. The code by email is another test's business.
  const { session } = await player.signIn();
  const sent = page.waitForResponse((response) => isClimb(new URL(response.url())) && response.request().method() === "POST");
  await store(page, signedIn(session));
  await page.reload();
  expect(await (await sent).json()).toMatchObject({ answers: rarest().slice(0, 1), unranked: true });
  await expect(question(page, 2)).toBeVisible();
});

test("the player who signs in from the climb is taken back to it", async ({ page, player }) => {
  await page.goto(ROUTES.pt.path);
  await page.getByRole("link", { name: g.signInToCount }).click();
  await expect(page.getByLabel(t.account.email)).toBeVisible();
  const { session } = await player.signIn();
  await store(page, signedIn(session));
  await page.reload();
  // The first sync redraws the page: past it, only the destination can change the button.
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: t.account.toChallenge }).click();
  await expect(page).toHaveURL(ROUTES.pt.path);
  await expect(page.getByText(g.counts)).toBeVisible();
  await page.goto(ROUTES.pt.signin);
  await expect(page.getByRole("link", { name: t.account.toProfile })).toBeVisible();
});

test("the group sees how high each one climbed, once theirs is over", async ({ browser, player, friend }) => {
  const answers = rarest();
  const ana = await deviceOf(player, browser, "Ana Lima");
  await ana.goto(ROUTES.pt.groups);
  await ana.getByLabel(g.groupName).fill("Alpinistas");
  await ana.getByRole("button", { name: g.create }).click();
  await expect(ana.getByRole("heading", { name: "Alpinistas", exact: true })).toBeVisible();
  const code = (await ana.getByText(/^[2-9A-HJKMNP-Z]{8}$/).textContent())!;
  const bia = await deviceOf(friend, browser, "Bia Souza");
  await bia.goto(ROUTES.pt.groups);
  await bia.getByLabel(g.code).fill(code);
  await bia.getByRole("button", { name: g.join }).click();
  const row = (page: Page, nickname: string) =>
    page.getByRole("list", { name: g.boardLabel("Alpinistas", g.periods.day) }).locator("> li").filter({ hasText: nickname });
  // The climb comes first.
  await expect(row(bia, "Ana Lima").getByRole("listitem").first()).toHaveText(`${t.path.name}: ${g.today.waiting}`);

  await ana.goto(ROUTES.pt.path);
  await climb(ana, answers);
  await ana.goto(ROUTES.pt.groups);
  await expect(row(ana, "Ana Lima")).toContainText(`${t.path.name}: ${g.today.climbed(t.path.metres("8.849"), 1000)}`);

  await bia.reload();
  await expect(row(bia, "Ana Lima")).toContainText(`${t.path.name}: ${g.today.played}`);
  await expect(bia.getByText(g.climbClosed)).toBeVisible();
  await expect(row(bia, "Ana Lima")).not.toContainText("1000");
  await bia.getByRole("link", { name: g.play(t.path.name) }).click();
  const last = answers.length - 1;
  await climb(bia, [wrongFor(0, answers), ...answers.slice(1, last)]);
  await bia.route(isClimb, (route) => route.abort());
  await climb(bia, answers.slice(last), last + 1);
  await bia.goto(ROUTES.pt.groups);
  // Played signed in, but the last answer is still here.
  await expect(bia.getByText(g.climbUnsent)).toBeVisible();
  await expect(row(bia, "Bia Souza")).toContainText(`${t.path.name}: ${g.today.unsent}`);
  await bia.unroute(isClimb);
  await expect(async () => {
    await bia.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(bia.getByText(g.climbUnsent)).toHaveCount(0, { timeout: 1000 });
  }).toPass();
  await expect(bia.getByText(g.climbClosed)).toHaveCount(0);
  await expect(row(bia, "Bia Souza")).toContainText(g.today.climbed(t.path.metres("7.079"), 800));
  await expect(row(bia, "Ana Lima")).toContainText(g.today.climbed(t.path.metres("8.849"), 1000));
});

test("a title earned by climbs of other devices is told once on this one", async ({ browser, player }) => {
  const [week, bands] = [[0, 1, 2, 3, 4, 5, 6].map((ago) => today() - ago), [5, 5, 5, 5, 5]];
  const rounds = week.map((day) => ({ mode: "path", day, round: { prompts: dailyPrompts(prompts, day).map((p) => p.id), answers: ["ARG", "FRA", "JPN", "EGY", "USA"], bands } }));
  const { error } = await (await player.signIn()).client.rpc("push_progress", { events: [], rounds });
  expect(error).toBeNull();

  const page = await deviceOf(player, browser);
  const notice = page.getByRole("status").filter({ hasText: t.titles.milestones.onTheRoad[0] });
  await page.goto(ROUTES.pt.path);
  await expect(page.getByText(t.path.over)).toBeVisible();
  await notice.scrollIntoViewIfNeeded();
  await page.waitForFunction((id) => localStorage.getItem("geolarium:profile")?.includes(id), "onTheRoad");
  for (const path of [ROUTES.pt.path, ROUTES.pt.lobby]) {
    // Each visit syncs again, and brings the last climbs once more.
    const synced = page.waitForResponse((response) => response.url().endsWith("/rpc/pull_progress"));
    await page.goto(path);
    await synced;
    await expect(page.getByText(t.path.metres("8.849")).filter({ visible: true }).first()).toBeVisible();
    await expect(notice).toHaveCount(0);
  }
});

test("an account erased in the middle of a climb leaves it playable on the device", async ({ browser, player }) => {
  const answers = rarest();
  const page = await deviceOf(player, browser);
  await page.goto(ROUTES.pt.path);
  await climb(page, answers.slice(0, 2));
  await admin.auth.admin.deleteUser(player.id);
  await climb(page, answers.slice(2), 3);
  await expect(page.getByRole("heading", { name: t.path.summit })).toBeVisible();
  expect(isDayOver((await climbOf(page))!)).toBe(true);
});
