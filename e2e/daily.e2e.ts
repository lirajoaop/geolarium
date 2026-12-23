import { expect, test, type Browser, type Page } from "@playwright/test";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { CONTENT, regionName, ROUTES } from "@/content";
import { dateKey, dayIndex, msUntilNextDay } from "@/engine/daily";
import { GUESS_LIMIT } from "@/engine/overtime";
import { HINT_COST } from "@/engine/scoring";
import type { Round } from "@/engine/round";
import type { DailyMode } from "@/engine/types";
import { getCountry, km } from "@/lib/game-data";
import { DAILY_URL, SITE_URL, supabase } from "./stack";

const t = CONTENT.pt;
const today = () => dayIndex(dateKey(new Date()));
const nameOf = (id: string) => getCountry(id).name.pt;

/** The day's answer, learned the way any anonymous player can: by giving up. */
async function answerOf(mode: DailyMode, day: number): Promise<string> {
  const response = await fetch(`${DAILY_URL}/v1/daily/giveup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode, day }),
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { target: string }).target;
}

/** `n` countries that are not the answer. */
function misses(answer: string, n: number): string[] {
  return ["FRA", "JPN", "AUS", "CAN", "ZAF", "IND", "NOR", "CHL"].filter((id) => id !== answer).slice(0, n);
}

/** Types a country and sends it, without waiting for the answer. */
async function send(page: Page, id: string) {
  await page.getByRole("combobox", { name: t.guess.label }).fill(nameOf(id));
  await page.keyboard.press("Enter");
}

const row = (page: Page, id: string) => page.getByRole("listitem").filter({ hasText: nameOf(id) });

async function guess(page: Page, id: string) {
  await send(page, id);
  await expect(row(page, id)).toBeVisible();
}

const result = (page: Page, title: string) => page.getByRole("heading", { name: title, exact: true });

/** The round as this browser saved it. */
const savedRound = (page: Page, mode: DailyMode, day: number) =>
  page.evaluate(
    ([mode, day]) => JSON.parse(localStorage.getItem("geolarium:progress") ?? "null")?.daily[mode][day] ?? null,
    [mode, day] as const,
  ) as Promise<Round | null>;

test.describe("signed out", () => {
  test("Hot/Cold: the answer reaches the browser only when the round ends", async ({ page }) => {
    const day = today();
    const answer = await answerOf("hotcold", day);
    const [miss] = misses(answer, 1);
    await page.goto(ROUTES.pt.hotcold);

    await guess(page, miss);
    const playing = await savedRound(page, "hotcold", day);
    expect(playing).toMatchObject({ target: "", guesses: [miss], status: "playing" });
    expect(playing?.clues?.[miss].km).toBe(km(miss, answer));

    await send(page, answer);
    await expect(result(page, t.result.won)).toBeVisible();
    expect(await savedRound(page, "hotcold", day)).toMatchObject({ target: answer, guesses: [miss, answer], status: "won" });

    await page.reload();
    await expect(result(page, t.result.won)).toBeVisible();
  });

  test("Flag: the server's picture, a hint in overtime and giving up", async ({ page }) => {
    const day = today();
    const answer = await answerOf("flag", day);
    await page.goto(ROUTES.pt.flag);

    const picture = page.getByRole("img", { name: t.flag.alt });
    await expect(picture).toHaveAttribute("src", `${DAILY_URL}/v1/daily/flag?day=${day}`);
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

    for (const id of misses(answer, GUESS_LIMIT.flag)) await guess(page, id);
    await page.getByRole("button", { name: t.overtime.hint(HINT_COST) }).click();
    await expect(page.getByRole("definition")).toHaveText(regionName("pt", getCountry(answer).subregion));
    expect((await savedRound(page, "flag", day))?.target).toBe("");

    await page.getByRole("button", { name: t.hotcold.giveUp }).click();
    await expect(result(page, t.result.lost)).toBeVisible();
    await expect(page.getByRole("img", { name: t.flag.altFull(nameOf(answer)) })).toBeVisible();
  });

  test("a guess the server never got is not lost", async ({ page }) => {
    const day = today();
    const [miss] = misses(await answerOf("hotcold", day), 1);
    await page.goto(ROUTES.pt.hotcold);

    await page.route(`${DAILY_URL}/**`, (route) => route.abort());
    await send(page, miss);
    await expect(page.getByText(t.guess.offline)).toBeVisible();
    expect(await savedRound(page, "hotcold", day)).toBeNull();

    await page.unroute(`${DAILY_URL}/**`);
    await page.keyboard.press("Enter");
    await expect(row(page, miss)).toBeVisible();
  });
});

test.describe("across midnight", () => {
  /** Opens the Flag challenge thirty seconds before the midnight that began today. */
  async function openLastNight(page: Page) {
    const now = new Date();
    await page.clock.install({ time: now.getTime() + msUntilNextDay(now) - 86_400_000 - 30_000 });
    await page.goto(ROUTES.pt.flag);
  }
  const pictureOf = (day: number) => `${DAILY_URL}/v1/daily/flag?day=${day}`;

  test("a round already begun goes on and ends on its own day", async ({ page }) => {
    const day = today() - 1;
    const answer = await answerOf("flag", day);
    const [miss] = misses(answer, 1);
    await openLastNight(page);
    await guess(page, miss);

    await page.clock.runFor(40_000);
    await expect(page.getByRole("img", { name: t.flag.alt })).toHaveAttribute("src", pictureOf(day));
    await send(page, answer);
    await expect(result(page, t.result.won)).toBeVisible();
    expect(await savedRound(page, "flag", day)).toMatchObject({ guesses: [miss, answer], status: "won" });
  });

  test("an untouched round turns into the new day's", async ({ page }) => {
    const day = today();
    await openLastNight(page);
    const picture = page.getByRole("img", { name: t.flag.alt });
    await expect(picture).toHaveAttribute("src", pictureOf(day - 1));
    await page.clock.runFor(40_000);
    await expect(picture).toHaveAttribute("src", pictureOf(day));
  });
});

test.describe("signed in", () => {
  const auth = { persistSession: false, autoRefreshToken: false };
  const admin = createClient(supabase.API_URL, supabase.SECRET_KEY, { auth });
  let player: { id: string; email: string; password: string };

  test.beforeEach(async () => {
    const email = `e2e-${crypto.randomUUID()}@example.com`;
    const password = crypto.randomUUID();
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    player = { id: data.user.id, email, password };
  });
  test.afterEach(async () => {
    // Their rounds go with them (`on delete cascade`).
    await admin.auth.admin.deleteUser(player.id);
  });

  async function signIn(): Promise<{ client: SupabaseClient; session: Session }> {
    const client = createClient(supabase.API_URL, supabase.PUBLISHABLE_KEY, { auth });
    const { data, error } = await client.auth.signInWithPassword(player);
    if (error) throw error;
    return { client, session: data.session };
  }

  /** What the site keeps in localStorage on a device that signed in (`src/lib/account.ts`). */
  const signedIn = (session: Session) => [
    { name: "geolarium:auth", value: JSON.stringify(session) },
    { name: "geolarium:signed-in", value: "true" },
  ];

  /** A browser of its own, signed in as the player. */
  async function device(browser: Browser): Promise<Page> {
    const { session } = await signIn();
    const context = await browser.newContext({
      storageState: { cookies: [], origins: [{ origin: SITE_URL, localStorage: signedIn(session) }] },
    });
    return context.newPage();
  }

  test("a round begun on one device goes on and ends on another", async ({ browser }) => {
    const day = today();
    const answer = await answerOf("hotcold", day);
    const [first, second] = misses(answer, 2);

    const phone = await device(browser);
    await phone.goto(ROUTES.pt.hotcold);
    await guess(phone, first);

    const laptop = await device(browser);
    await laptop.goto(ROUTES.pt.hotcold);
    await expect(row(laptop, first)).toBeVisible();
    await send(laptop, answer);
    await expect(result(laptop, t.result.won)).toBeVisible();

    // The phone still shows the round in play: its next guess finds it already won.
    await send(phone, second);
    await expect(result(phone, t.result.won)).toBeVisible();
    expect(await savedRound(phone, "hotcold", day)).toMatchObject({ target: answer, guesses: [first, answer], status: "won" });
  });

  // The server saw only the last guess: its short copy must not replace the whole round.
  test("a round begun signed out is synced whole", async ({ page }) => {
    const day = today();
    const answer = await answerOf("hotcold", day);
    const guesses = [...misses(answer, 2), answer];
    await page.goto(ROUTES.pt.hotcold);
    await guess(page, guesses[0]);
    await guess(page, guesses[1]);

    const { client, session } = await signIn();
    await page.evaluate((items) => items.forEach(({ name, value }) => localStorage.setItem(name, value)), signedIn(session));
    await page.reload();
    await expect(row(page, guesses[1])).toBeVisible();
    await send(page, answer);
    await expect(result(page, t.result.won)).toBeVisible();

    const synced = async () => (await client.from("daily_rounds").select("mode, day, round")).data;
    await expect
      .poll(synced, { timeout: 10_000 })
      .toEqual([{ mode: "hotcold", day, round: expect.objectContaining({ target: answer, guesses, status: "won" }) }]);
    const state = await fetch(`${DAILY_URL}/v1/daily/state?mode=hotcold&day=${day}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    expect(await state.json()).toMatchObject({ unranked: true, guesses: [{ guess: answer }] });
  });
});
