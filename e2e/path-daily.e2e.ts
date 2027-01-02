import { expect, test, type Browser, type Page } from "@playwright/test";
import { CONTENT, RESULT_ROUTE, ROUTES } from "@/content";
import rarity from "@/data/rarity.json";
import { challengeNumber, dateKey, dayIndex } from "@/engine/daily";
import { cardKey, legacyEvents } from "@/engine/events";
import { INTERVALS } from "@/engine/leitner";
import { dailyPrompts } from "@/engine/path-daily";
import type { PathDay, PathDays } from "@/engine/path-days";
import type { PathSave } from "@/engine/path-save";
import { emptyProgress, serializeProgress } from "@/engine/progress";
import { deriveXp, levelOf } from "@/engine/progression";
import { buildPrompts, type Answer } from "@/engine/prompts";
import { startSync } from "@/engine/sync";
import { TITLES, titleStates, type TitleId } from "@/engine/titles";
import { FACETS } from "@/engine/types";
import { countries, countryById, needsDot } from "@/lib/game-data";
import { questionText } from "@/lib/question-text";
import { onCanvas } from "./canvas";

const t = CONTENT.pt;
const prompts = buildPrompts(countries, rarity);
const name = (id: string) => countryById.get(id)!.name.pt;
/** Noon in Brasília of the day the tests are played on, and that day's index. */
const NOON = new Date("2027-01-15T15:00:00Z");
const DAY = dayIndex(dateKey(NOON));
const later = (days: number) => new Date(NOON.getTime() + days * 86_400_000);

/** The rarest answer to each question of a day, no country twice. */
function rarestOf(day: number): string[] {
  const used: string[] = [];
  for (const { answers } of dailyPrompts(prompts, day)) used.push(answers.findLast((a) => !used.includes(a.id))!.id);
  return used;
}

/** A day already played, with these bands. */
function played(day: number, bands: PathDay["bands"], flown = bands.length): PathDay {
  return { prompts: dailyPrompts(prompts, day).map((p) => p.id), answers: rarestOf(day).slice(0, bands.length), bands, flown };
}

/**
 * Stops the date of the page at a moment, from now on and after each load. Only
 * the date: `page.clock` also takes the frames over, so a scene drawn by the
 * processor would seem to run on time and never give way to the drawn globe.
 */
async function setNow(page: Page, now: Date) {
  const stop = (time: number) => {
    const page = window as typeof window & { stoppedAt?: number };
    if (page.stoppedAt === undefined) {
      window.Date = new Proxy(Date, {
        construct: (date, args) => (args.length ? Reflect.construct(date, args) : new date(page.stoppedAt!)),
        get: (date, key) => (key === "now" ? () => page.stoppedAt! : Reflect.get(date, key)),
      });
    }
    page.stoppedAt = time;
  };
  await page.addInitScript(stop, now.getTime());
  await page.evaluate(stop, now.getTime());
}

/** Puts climbs of other days, or of today, in this browser. */
async function store(page: Page, days: Record<number, PathDay>) {
  await page.addInitScript((save) => {
    if (!localStorage.getItem("geolarium:climb-daily")) localStorage.setItem("geolarium:climb-daily", save);
  }, JSON.stringify({ version: 1, days }));
}

const title = (page: Page) => page.getByRole("heading", { level: 1 });
const titleOf = (day: number) => `${t.path.name} ${t.path.number(challengeNumber(day))}`;
const progress = (page: Page, n: number) => page.getByText(t.path.progress(n, 5), { exact: true });
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("geolarium:climb-daily")!).days as Record<string, PathDay>);

async function answer(page: Page, id: string) {
  await page.getByRole("combobox", { name: t.path.answer.label }).fill(name(id));
  await page.getByRole("button", { name: t.path.answer.submit }).click();
}

/** Takes the result in and waits for the next question, or for the end. */
async function goOn(page: Page, answered: number) {
  const button = page.getByRole("button", { name: /^(Subir|Continuar)/ });
  const next = answered === 5 ? page.getByText(t.path.over) : progress(page, answered + 1);
  await expect(async () => {
    // The button rests for a moment after the result comes in, and leaves the screen once it is taken.
    if (await button.isVisible()) await button.click({ timeout: 5000 });
    await expect(next).toBeVisible({ timeout: 1500 });
  }).toPass();
}

test.beforeEach(async ({ page }) => {
  await setNow(page, NOON);
  await page.emulateMedia({ reducedMotion: "reduce" });
  // Drawn by the processor, as in WebKit, each opening of the scene would take half a minute. `path.e2e.ts` waits for it.
  await onCanvas(page, "off");
});

test("the climb of the day is played once, shared, and waits for tomorrow", async ({ page }) => {
  await page.addInitScript(() => {
    const shared: string[] = ((window as unknown as { shared: string[] }).shared = []);
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text: string) => void shared.push(text) } });
  });
  const answers = rarestOf(DAY);
  await page.goto(ROUTES.pt.lobby);
  await page.getByRole("main").getByText(t.path.start).click();
  await expect(title(page)).toHaveText(titleOf(DAY));

  const questions = dailyPrompts(prompts, DAY);
  // A country right for none of the questions misses the third one.
  const wrong = countries.find((c) => !questions.some((q) => q.answers.some((a) => a.id === c.id)))!.id;
  answers[2] = wrong;
  for (const [i, id] of answers.entries()) {
    await expect(page.getByText(questionText(questions[i], "pt"), { exact: true })).toBeVisible();
    await answer(page, id);
    if (i === 1) {
      // A reload in the middle of a result finds it again.
      await expect(page.getByRole("heading", { name: name(id) })).toBeVisible();
      await page.reload();
      await expect(page.getByRole("heading", { name: name(id) })).toBeVisible();
    }
    await goOn(page, i + 1);
  }

  const height = t.path.metres("7.079");
  await expect(page.getByText(height).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText(t.result.next)).toBeVisible();
  await page.getByRole("button", { name: t.path.share }).click();
  const [text] = await page.evaluate(() => (window as unknown as { shared: string[] }).shared);
  expect(text).toBe(`Geolarium #${challengeNumber(DAY)} · ${t.path.name} ${height}\n🟨🟨❌🟨🟨\n${new URL(ROUTES.pt.path, page.url()).href}`);
  expect(countries.filter((c) => text.includes(c.name.pt))).toEqual([]);

  // Coming back the same day shows the end, not a new round.
  await page.goto(ROUTES.pt.lobby);
  await page.getByRole("main").getByText(height).click();
  await expect(page.getByText(t.path.over)).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(t.path.over)).toBeVisible();
});

test("a climb begun with questions no longer drawn is played to the end", async ({ page }) => {
  // The comparisons of the day give way to ones that are not drawn any more.
  const asked = dailyPrompts(prompts, DAY).map((drawn) => prompts.find((p) => p.kind === drawn.kind && p.undrawn) ?? drawn);
  expect(asked.filter((p) => p.undrawn)).toHaveLength(2);
  const answers: string[] = [];
  for (const q of asked) answers.push(q.answers.findLast((a) => !answers.includes(a.id))!.id);
  await store(page, { [DAY]: { prompts: asked.map((p) => p.id), answers: answers.slice(0, 1), bands: [5], flown: 1 } });
  await page.goto(ROUTES.pt.path);
  for (let i = 1; i < asked.length; i++) {
    await expect(page.getByText(questionText(asked[i], "pt"), { exact: true })).toBeVisible();
    await answer(page, answers[i]);
    await goOn(page, i + 1);
  }
  await expect(page.getByText(t.path.metres("8.849")).filter({ visible: true }).first()).toBeVisible();
  expect((await saved(page))[DAY]).toMatchObject({ prompts: asked.map((p) => p.id), bands: [5, 5, 5, 5, 5] });
});

test("the next day asks other questions and the streak grows", async ({ page }) => {
  const streak = (days: number) => page.getByRole("region", { name: t.streak.title }).getByText(t.streak.days(days), { exact: true });
  await store(page, { [DAY - 1]: played(DAY - 1, [5, null, 3, 2, 1]), [DAY]: played(DAY, [5, 5, 5, 5, 5], 4) });
  await page.goto(ROUTES.pt.path);
  await goOn(page, 5);
  await expect(page.getByRole("heading", { name: t.path.summit })).toBeVisible();
  await page.goto(ROUTES.pt.lobby);
  await expect(streak(2)).toBeVisible();
  await expect(page.getByText(t.streak.perfect(1))).toBeVisible();

  await setNow(page, later(1));
  await page.goto(ROUTES.pt.lobby);
  // Not broken by a day still to be played.
  await expect(streak(2)).toBeVisible();
  await page.getByRole("main").getByText(t.path.start).click();
  await expect(title(page)).toHaveText(titleOf(DAY + 1));
  for (const [i, id] of rarestOf(DAY + 1).entries()) {
    await answer(page, id);
    await goOn(page, i + 1);
  }
  await page.goto(ROUTES.pt.profile);
  // Only climbs: the figures are there all the same.
  await expect(page.locator("dl").first().getByText("3", { exact: true })).toBeVisible();
  const stats = page.getByRole("region", { name: t.path.name });
  await expect(stats.getByText(t.path.metres("8.849"))).toBeVisible();
  expect(Object.keys(await saved(page)).map(Number)).toEqual([DAY - 1, DAY, DAY + 1]);
});

test("a climb begun before midnight ends after it, and counts for its own day", async ({ page }) => {
  const passMidnight = async (days: number) => {
    await setNow(page, later(days));
    // The page looks at the day again when the player comes back to it.
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  };
  await page.goto(ROUTES.pt.path);
  await expect(title(page)).toHaveText(titleOf(DAY));
  // Untouched, it turns over.
  await passMidnight(1);
  await expect(title(page)).toHaveText(titleOf(DAY + 1));

  const answers = rarestOf(DAY + 1);
  await answer(page, answers[0]);
  await goOn(page, 1);
  await passMidnight(2);
  await expect(progress(page, 2)).toBeVisible();
  for (const [i, id] of answers.slice(1).entries()) {
    await answer(page, id);
    await goOn(page, i + 2);
  }
  await expect(title(page)).toHaveText(titleOf(DAY + 1));
  expect((await saved(page))[DAY + 1].answers).toEqual(answers);
  await page.getByRole("button", { name: t.path.toToday }).click();
  await expect(title(page)).toHaveText(titleOf(DAY + 2));
  await expect(progress(page, 1)).toBeVisible();
  // The focus goes on to the new question, not back to the top of the page.
  await expect(page.locator("main :focus")).toBeVisible();
});

test("climbs from before any sign-in stay with the first account", async ({ page }) => {
  await store(page, { [DAY]: played(DAY, [5, 5, 5, 5, 5]) });
  const signedInAs = async (owner: string) => {
    await page.evaluate((save) => localStorage.setItem("geolarium:progress", save), JSON.stringify(serializeProgress(startSync(emptyProgress(), owner))));
    await page.reload();
  };
  const height = page.getByRole("main").getByText(t.path.metres("8.849"));
  await page.goto(ROUTES.pt.lobby);
  await expect(height).toBeVisible();
  await signedInAs("ana");
  await expect(height).toBeVisible();
  await signedInAs("bia");
  await expect(page.getByRole("main").getByText(t.path.start)).toBeVisible();
  await expect(height).toBeHidden();
});

test("the seventh day in a row earns its title, told once", async ({ page }) => {
  const week = Object.fromEntries([1, 2, 3, 4, 5, 6].map((ago) => [DAY - ago, played(DAY - ago, [1, 1, 1, 1, null])]));
  await store(page, { ...week, [DAY]: played(DAY, [5, 5, 5, 5, 5], 4) });
  const [name] = t.titles.milestones.onTheRoad;
  const notice = page.getByRole("status").filter({ hasText: name });
  await page.goto(ROUTES.pt.path);
  await expect(notice).toHaveCount(0);
  await goOn(page, 5);
  await expect(notice).toBeVisible();
  await notice.scrollIntoViewIfNeeded();
  await page.waitForFunction((id) => localStorage.getItem("geolarium:profile")?.includes(id), "onTheRoad");
  for (const path of [ROUTES.pt.path, ROUTES.pt.lobby]) {
    await page.goto(path);
    await expect(page.getByText(t.path.metres("8.849")).filter({ visible: true }).first()).toBeVisible();
    await expect(notice).toHaveCount(0);
  }
  await page.goto(ROUTES.pt.profile);
  await expect(page.getByRole("img", { name }).or(page.getByText(name)).first()).toBeVisible();
});

test("a climb gives XP and colours the countries it got right", async ({ page }) => {
  const questions = dailyPrompts(prompts, DAY);
  const answers = rarestOf(DAY);
  // The second one is missed, and the last is the largest country there is: the atlas opens on it.
  answers[1] = countries.find((c) => !questions.some((q) => q.answers.some((a) => a.id === c.id)))!.id;
  const largest = questions[4].answers.filter((a) => !answers.slice(0, 4).includes(a.id)).sort((a, b) => countryById.get(b.id)!.areaKm2 - countryById.get(a.id)!.areaKm2)[0];
  answers[4] = largest.id;
  await page.goto(ROUTES.pt.path);
  for (const [i, id] of answers.entries()) {
    await answer(page, id);
    await goOn(page, i + 1);
  }
  await expect(page.getByRole("status").filter({ hasText: t.titles.milestones.firstColour[0] })).toBeVisible();

  const xp = 10 + 4 * (5 + 5 + 5 + largest.band);
  const { level, into, needed } = levelOf(xp);
  await page.goto(ROUTES.pt.profile);
  await expect(page.getByText(t.profile.level(level), { exact: true })).toBeVisible();
  await expect(page.getByText(t.profile.xp(into, needed), { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: t.profile.emptyTitle })).toHaveCount(0);

  await page.goto(ROUTES.pt.atlas);
  await expect(page.getByText(t.atlas.onlyClimbed)).toBeVisible();
  await expect(page.getByRole("heading", { name: `${t.discovery.title} · ${t.discovery.world(2)}` })).toBeVisible();
  const globe = page.locator("main canvas").first();
  const colour = () => globe.evaluate((canvas: HTMLCanvasElement) => [...canvas.getContext("2d")!.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data.slice(0, 3)]);
  /** The colour of a country just begun, in the light theme. */
  const begun = [255, 210, 87];
  await expect.poll(colour).toEqual(begun);
  await globe.click();
  await expect(page.getByText(t.atlas.tapped(name(largest.id), t.atlas.climbed)).first()).toBeVisible();
  // The boxes of its flag and its location are still to begin.
  await expect(page.getByText(`${t.facets.flag} · ${t.atlasPlay.stakeNew}`)).toBeVisible();
  await page.getByRole("button", { name: t.atlasPlay.close, exact: true }).click();
  await page.getByRole("button", { name: t.facets.flag }).click();
  await expect.poll(colour).not.toEqual(begun);
  await expect(page.getByRole("button", { name: t.facets.flag })).toContainText(t.atlas.count(0, countries.length));
});

test("the climbs played before they gave XP are told in a single notice", async ({ page }) => {
  // Two months of climbs, with a new country in each answer while the question has one.
  const found = new Set<string>();
  const climbOf = (day: number): PathDay => {
    const asked = dailyPrompts(prompts, day);
    const given: Answer[] = [];
    for (const { answers } of asked) {
      const left = answers.filter((a) => !given.some((g) => g.id === a.id));
      given.push(left.find((a) => !found.has(a.id)) ?? left[0]);
      found.add(given.at(-1)!.id);
    }
    return { prompts: asked.map((p) => p.id), answers: given.map((a) => a.id), bands: given.map((a) => a.band), flown: 5 };
  };
  const days = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [DAY - 1 - i, climbOf(DAY - 1 - i)]));
  const climbs: PathDays = { version: 1, days };
  const { level } = levelOf(deriveXp([], climbs).total);
  const titles = titleStates(emptyProgress(), climbs, countries, needsDot).filter((s) => s.earned);
  expect(level).toBeGreaterThan(5);
  expect(titles.length).toBeGreaterThan(6);
  await store(page, days);
  // What the notice had told until then: the titles of the streak.
  await page.addInitScript(() => {
    if (!localStorage.getItem("geolarium:profile")) localStorage.setItem("geolarium:profile", JSON.stringify({ nickname: null, gender: "neutral", title: null, seen: { titles: ["onTheRoad", "atlasHabit"], level: 1 } }));
  });
  const notice = page.getByRole("status").filter({ has: page.getByRole("link", { name: t.profile.seeProfile }) });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(ROUTES.pt.lobby);
  await expect(notice).toHaveCount(1);
  await expect(notice).toContainText(t.profile.levelUp(level));
  await expect(notice).toContainText(t.profile.unlocked(titles.length - 2));
  await notice.scrollIntoViewIfNeeded();
  await page.waitForFunction((level) => JSON.parse(localStorage.getItem("geolarium:profile")!).seen.level === level, level);
  for (const path of [ROUTES.pt.atlas, ROUTES.pt.path, ROUTES.pt.lobby]) {
    await page.goto(path);
    await expect(page.getByRole("main").getByRole("heading").first()).toBeVisible();
    await expect(notice).toHaveCount(0);
  }
});

test("the challenges of the day lead to each other", async ({ page }) => {
  const others = page.getByRole("navigation", { name: t.path.alsoToday });
  const toClimb = page.getByRole("main").getByRole("link", { name: t.path.toToday });
  const setHotCold = (status: "playing" | "won") =>
    page.evaluate(([day, round]) => localStorage.setItem("geolarium:progress", JSON.stringify({ version: 2, daily: { hotcold: { [day]: round }, flag: {} }, events: [] })), [
      DAY,
      { target: "BRA", guesses: ["BRA"], status, hints: 0 },
    ] as const);
  await page.goto(ROUTES.pt.lobby);
  await setHotCold("won");
  await page.goto(ROUTES.pt.hotcold);
  await toClimb.click();
  await expect(title(page)).toHaveText(titleOf(DAY));
  await page.goto(`${RESULT_ROUTE.pt}/anything`);
  await expect(toClimb).toBeVisible();

  await page.evaluate((save) => localStorage.setItem("geolarium:climb-daily", save), JSON.stringify({ version: 1, days: { [DAY]: played(DAY, [1, 1, 1, 1, 1]) } }));
  await page.goto(ROUTES.pt.hotcold);
  await expect(page.getByRole("main").getByRole("link", { name: t.result.back })).toBeVisible();
  await expect(toClimb).toHaveCount(0);
  await page.goto(ROUTES.pt.path);
  await expect(others.getByRole("link")).toHaveText([t.modes.flag.name]);
  await setHotCold("playing");
  await page.reload();
  await expect(others.getByRole("link")).toHaveText([t.modes.hotcold.name, t.modes.flag.name]);
});

test("free climbs leave the climb of the day alone", async ({ page }) => {
  await store(page, { [DAY]: played(DAY, [5, 5]) });
  await page.goto(ROUTES.pt.pathFree);
  await expect(title(page)).toHaveText(t.path.free.name);
  await expect(progress(page, 1)).toBeVisible();
  await answer(page, "BRA");
  await goOn(page, 1);
  expect((await saved(page))[DAY].answers).toHaveLength(2);
  await page.goto(ROUTES.pt.lobby);
  await page.getByRole("main").getByText(t.path.resume(2, 5)).click();
  await expect(progress(page, 3)).toBeVisible();
});

test("two tabs play the same climb", async ({ page, context }) => {
  const other = await context.newPage();
  await onCanvas(other, "off");
  await setNow(other, NOON);
  await other.emulateMedia({ reducedMotion: "reduce" });
  for (const tab of [page, other]) {
    await tab.goto(ROUTES.pt.path);
    await expect(progress(tab, 1)).toBeVisible();
  }
  const [first, second] = rarestOf(DAY);
  await answer(page, first);
  await expect(other.getByRole("heading", { name: name(first) })).toBeVisible();
  await goOn(other, 1);
  await answer(other, second);
  await expect(page.getByRole("heading", { name: name(second) })).toBeVisible();
  expect((await saved(page))[DAY].answers).toEqual([first, second]);
});

test("a tab left open on an older version does not write over a climb it can't read", async ({ page, context }) => {
  const newer = await context.newPage();
  await newer.goto(ROUTES.pt.atlas);
  const write = (day: PathDay) => newer.evaluate((save) => localStorage.setItem("geolarium:climb-daily", save), JSON.stringify({ version: 1, days: { [DAY]: day } }));
  await page.goto(ROUTES.pt.path);
  await expect(progress(page, 1)).toBeVisible();

  // A newer version of the game, in the other tab, asks a question this one lacks.
  const known = played(DAY, [5, 4]);
  const unknown = { ...known, prompts: ["relief:BRA", ...known.prompts.slice(1)] };
  await write(unknown);
  const reload = page.getByRole("button", { name: t.path.outdated.reload });
  await expect(reload).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveCount(0);
  expect((await saved(page))[DAY]).toEqual(unknown);

  // One it can read takes the notice away.
  await write(known);
  await expect(progress(page, 3)).toBeVisible();

  // The page just loaded is as new as there is: the day begins again rather than staying closed.
  await write(unknown);
  await reload.click();
  await expect(progress(page, 1)).toBeVisible();
  // That goes for this page alone: an older one the Back button brings back still asks for it.
  await page.reload();
  await reload.click();
  await expect(progress(page, 1)).toBeVisible();
  expect((await saved(page))[DAY]).toEqual(unknown);
  const [first] = rarestOf(DAY);
  await answer(page, first);
  await expect(page.getByRole("heading", { name: name(first) })).toBeVisible();
  expect((await saved(page))[DAY]).toMatchObject({ prompts: dailyPrompts(prompts, DAY).map((p) => p.id), answers: [first] });
});

test("a finished climb with a question only a newer version knows asks for the reload too", async ({ page }) => {
  const over = played(DAY, [5, 4, 3, 2, 1]);
  await store(page, { [DAY]: { ...over, prompts: ["language:tlh", ...over.prompts.slice(1)] } });
  await page.goto(ROUTES.pt.path);
  await expect(page.getByRole("button", { name: t.path.outdated.reload })).toBeVisible();
});

test("a tab left open on an older version does not write over a free climb it can't read", async ({ page, context }) => {
  const freeClimb = (tab: Page) => tab.evaluate(() => JSON.parse(localStorage.getItem("geolarium:path")!) as PathSave);
  await page.goto(ROUTES.pt.pathFree);
  await expect(progress(page, 1)).toBeVisible();
  const newer = await context.newPage();
  await newer.goto(ROUTES.pt.atlas);
  const write = (save: PathSave) => newer.evaluate((save) => localStorage.setItem("geolarium:path", save), JSON.stringify(save));

  const first = await freeClimb(page);
  const known = { ...first, answers: ["BRA", "FRA"], flown: 2 };
  const unknown = { ...known, prompts: ["relief:BRA", ...known.prompts.slice(1)] };
  await write(unknown);
  const reload = page.getByRole("button", { name: t.path.outdated.reload });
  await expect(reload).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveCount(0);
  expect(await freeClimb(page)).toEqual(unknown);

  await write(known);
  await expect(progress(page, 3)).toBeVisible();

  // Not even the page just loaded can read it: another climb begins, with the questions asked lately kept out.
  await write(unknown);
  await reload.click();
  await expect(progress(page, 1)).toBeVisible();
  const begun = await freeClimb(page);
  expect(begun).toMatchObject({ answers: [], recent: [...unknown.recent, ...begun.prompts] });
});

async function onPhone(browser: Browser, width: number, height: number, bands: PathDay["bands"]) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  const page = await context.newPage();
  await setNow(page, NOON);
  if (bands.length) await store(page, { [DAY]: played(DAY, bands) });
  await page.goto(ROUTES.pt.path);
  return page;
}

for (const { width, height } of [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 412, height: 732 }, { width: 740, height: 360 }]) {
  test(`the climb of the day fits a phone of ${width} by ${height}`, async ({ browser }) => {
    const asking = await onPhone(browser, width, height, []);
    await expect(asking.getByRole("combobox")).toBeInViewport({ ratio: 1 });
    await asking.context().close();

    const over = await onPhone(browser, width, height, [5, 1, 3, 2, 4]);
    await expect(over.getByRole("heading", { level: 2 })).toBeInViewport({ ratio: 1 });
    await expect(over.getByRole("button", { name: t.path.share })).toBeInViewport({ ratio: 1 });
    expect(await over.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await over.context().close();
  });
}

for (const locale of ["pt", "en"] as const) {
  test(`the end of the climb shows what it unlocked and the button to share on the first screen of a phone on its side, in ${locale}`, async ({ browser }) => {
    const t = CONTENT[locale];
    // Every country mastered, with the longest names among the titles still to be told.
    const fresh: TitleId[] = ["connoisseur:Americas", "cartographer:Americas", "connoisseur:Oceania", "archipelago", "solidGround", "smallWonders"];
    const box = 5;
    const progress = { ...emptyProgress(), events: legacyEvents(Object.fromEntries(countries.flatMap(({ id }) => FACETS.map((facet) => [cardKey(id, facet), { box, due: DAY + INTERVALS[box - 1] - 1 }])))) };
    const seen = { titles: TITLES.map(({ id }) => id).filter((id) => !fresh.includes(id)), level: 1 };
    // The two longest headings: the lowest climb and the perfect one.
    for (const bands of [[1, 1, 1, null, 1], [5, 5, 5, 5, 5]] as PathDay["bands"][]) {
      const context = await browser.newContext({ viewport: { width: 568, height: 320 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
      const page = await context.newPage();
      await setNow(page, NOON);
      await onCanvas(page, "off");
      await store(page, { [DAY]: played(DAY, bands) });
      await page.addInitScript(([progress, profile]) => {
        localStorage.setItem("geolarium:progress", progress);
        localStorage.setItem("geolarium:profile", profile);
      }, [JSON.stringify(serializeProgress(progress)), JSON.stringify({ nickname: null, gender: "neutral", title: null, seen })]);
      await page.goto(ROUTES[locale].path);
      const card = page.locator("main section").first();
      const notice = card.getByRole("status");
      await expect(notice).toContainText(t.profile.unlocked(fresh.length));
      for (const [width, height] of [[568, 320], [640, 360], [667, 375], [740, 360], [780, 360], [844, 390], [932, 430]]) {
        await page.setViewportSize({ width, height });
        const at = `${bands}, ${width}x${height}`;
        for (const part of [card.getByRole("heading"), notice, card.getByRole("button", { name: t.path.share })]) await expect(part, at).toBeInViewport({ ratio: 1 });
        await expect(title(page), at).toBeInViewport({ ratio: 1 });
        expect(await page.evaluate(() => [window.scrollY, document.documentElement.scrollWidth]), at).toEqual([0, width]);
        for (const button of await card.getByRole("button").all()) expect((await button.boundingBox())!.height, at).toBeGreaterThanOrEqual(44);
      }
      // Seen where it is, with no scroll.
      await page.setViewportSize({ width: 568, height: 320 });
      await page.waitForFunction(() => JSON.parse(localStorage.getItem("geolarium:profile")!).seen.level > 1);
      await context.close();
    }
  });
}

test("the longest first question of a day fits a phone on its side", async ({ browser }) => {
  const longest = { pt: "trait:outnumbers-neighbours", en: "higher:USA" };
  for (const locale of ["pt", "en"] as const) {
    // One day that opens with it, whenever it comes.
    const day = Array.from({ length: 5000 }, (_, i) => DAY + i).find((day) => dailyPrompts(prompts, day)[0].id === longest[locale])!;
    const context = await browser.newContext({ viewport: { width: 568, height: 320 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
    const page = await context.newPage();
    await setNow(page, later(day - DAY));
    await onCanvas(page, "off");
    await page.goto(ROUTES[locale].path);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(questionText(prompts.find(({ id }) => id === longest[locale])!, locale));
    for (const [width, height] of [[568, 320], [640, 360], [740, 360]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight), `${locale}, ${width}x${height}`).toBe(height);
    }
    await context.close();
  }
});

for (const { width, height } of [{ width: 1280, height: 720 }, { width: 1366, height: 630 }]) {
  test(`the rules of the first question leave room to the drawn scale at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(ROUTES.pt.path);
    await expect(page.getByText(t.path.intro).filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("combobox")).toBeInViewport({ ratio: 1 });
    await expect(page.locator("[data-balloon]")).toBeInViewport({ ratio: 1 });
    /** From the top down, the peaks of the scale, and what stands around them. */
    const { peaks, above, card } = await page.evaluate(() => {
      const box = (element: Element) => {
        const { left, right, top, bottom } = element.getBoundingClientRect();
        return { left, right, top, bottom };
      };
      const scale = document.querySelector("[data-balloon]")!.parentElement!;
      const head = document.querySelector("main h1")!;
      return {
        peaks: [...scale.querySelectorAll(":scope > :not([data-balloon])")].map(box).reverse(),
        above: [box(document.querySelector("header")!), box(head.parentElement!.parentElement!), box(document.querySelector("main p .tabular-nums")!.parentElement!)],
        card: box(document.querySelector("main section")!),
      };
    });
    expect(peaks).toHaveLength(6);
    for (const [i, peak] of peaks.slice(1).entries()) expect(peak.top).toBeGreaterThanOrEqual(peaks[i].bottom);
    expect(peaks.at(-1)!.bottom).toBeLessThan(card.top);
    for (const panel of above) for (const peak of peaks) expect(peak.top >= panel.bottom || peak.left >= panel.right || peak.right <= panel.left).toBe(true);
  });
}

test("coming back to the climb after midnight opens the new day's, whatever was left", async ({ page }) => {
  const seed = (key: string, value: unknown) => page.evaluate(([key, value]) => localStorage.setItem(key, value), [key, JSON.stringify(value)] as const);
  /** Goes to the lobby inside the game, so the climb is kept, and lets midnight pass there. */
  const sleepInLobby = async (days: number) => {
    await page.getByRole("link", { name: `Geolarium, ${t.home}` }).click();
    await expect(page.getByRole("heading", { level: 1, name: t.hero })).toBeVisible();
    await setNow(page, later(days));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  };
  await store(page, { [DAY]: played(DAY, [5, 5, 5, 5, 5]) });
  await page.goto(ROUTES.pt.path);
  await expect(page.getByText(t.path.over)).toBeVisible();

  await sleepInLobby(1);
  await page.getByRole("main").getByText(t.path.start).click();
  await expect(title(page)).toHaveText(titleOf(DAY + 1));
  await expect(progress(page, 1)).toBeVisible();
  await answer(page, rarestOf(DAY + 1)[0]);
  await goOn(page, 1);

  // Left half way, and reached from the end of another challenge.
  await sleepInLobby(2);
  const won = { target: "BRA", guesses: ["BRA"], status: "won", hints: 0 };
  await seed("geolarium:progress", { version: 2, daily: { hotcold: { [DAY + 2]: won }, flag: {} }, events: [] });
  await page.evaluate(() => window.dispatchEvent(new StorageEvent("storage", { key: "geolarium:progress" })));
  await page.getByRole("main").getByRole("link", { name: t.modes.hotcold.name }).click();
  await page.getByRole("main").getByRole("link", { name: t.path.toToday }).click();
  await expect(title(page)).toHaveText(titleOf(DAY + 2));
  await expect(progress(page, 1)).toBeVisible();
  expect((await saved(page))[DAY + 1].answers).toHaveLength(1);

  // The same day, the climb goes on where it was.
  await answer(page, rarestOf(DAY + 2)[0]);
  await goOn(page, 1);
  await page.getByRole("link", { name: `Geolarium, ${t.home}` }).click();
  await page.getByRole("main").getByText(t.path.resume(1, 5)).click();
  await expect(progress(page, 2)).toBeVisible();
});

test("the profile shows the title of who only climbs, over the invitation to the atlas", async ({ page }) => {
  // No right answer: a title and a little XP, with the atlas still blank.
  await store(page, Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((ago) => [DAY - ago, played(DAY - ago, [null, null, null, null, null])])));
  await page.addInitScript(() => localStorage.setItem("geolarium:profile", JSON.stringify({ nickname: null, gender: "neutral", title: "onTheRoad", seen: null })));
  await page.goto(ROUTES.pt.profile);
  const top = page.getByRole("main").locator("section").first();
  await expect(top.getByText(t.titles.milestones.onTheRoad[0], { exact: true })).toBeVisible();
  await expect(top.getByText(t.profile.level(1), { exact: true })).toBeVisible();
  await expect(top.getByRole("heading", { name: t.profile.emptyTitle })).toBeVisible();
});

test("the title of the day and a height of thousands of metres stay in one line over the globe of a phone on its side", async ({ page }) => {
  // The number of today, and the first one of four digits.
  const days = [DAY, Array.from({ length: 2000 }, (_, day) => day).find((day) => challengeNumber(day) === 1000)!];
  await store(page, Object.fromEntries(days.map((day) => [day, played(day, [5, 5, 5], 2)])));
  for (const day of days) {
    await setNow(page, later(day - DAY));
    for (const locale of ["pt", "en"] as const) {
      await page.goto(ROUTES[locale].path);
      await expect(page.getByRole("button", { name: CONTENT[locale].path.bands[4] }).first()).toBeVisible();
      for (const [width, height] of [[640, 360], [656, 360], [667, 375], [740, 360], [768, 360], [780, 360], [844, 390], [932, 430]]) {
        await page.setViewportSize({ width, height });
        const at = `${locale}, number ${challengeNumber(day)}, ${width}x${height}`;
        const metres = page.getByText(CONTENT[locale].path.metres(locale === "pt" ? "3.540" : "3,540"), { exact: true });
        for (const text of [title(page), metres]) {
          await expect.poll(() => text.evaluate((element) => element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight)), at).toBeLessThan(1.5);
        }
        expect((await page.getByRole("application").or(page.locator("main [role=status]").first().locator("..")).first().boundingBox())!.height, at).toBeGreaterThanOrEqual(160);
      }
    }
  }
});
