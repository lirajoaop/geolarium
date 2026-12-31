import { expect, type Page } from "@playwright/test";
import { CONTENT, regionName, ROUTES } from "@/content";
import { msUntilNextDay } from "@/engine/daily";
import { GUESS_LIMIT } from "@/engine/overtime";
import { HINT_COST } from "@/engine/scoring";
import type { Round } from "@/engine/round";
import type { DailyMode } from "@/engine/types";
import { km } from "@/lib/distances";
import { getCountry } from "@/lib/game-data";
import { answerOf, misses, nameOf, send, today } from "./challenge";
import { signedIn, store, test } from "./player";
import { DAILY_URL } from "./stack";

const t = CONTENT.pt;

/** The row of a guess once its clue came: until then it only says so. */
const row = (page: Page, id: string) => page.getByRole("listitem").filter({ hasText: nameOf(id), hasNotText: t.guess.waiting });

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

  test("two tabs that save at the same moment keep both rounds", async ({ context }) => {
    const day = today();
    const modes = ["hotcold", "flag"] as const;
    const pages = await Promise.all(modes.map(() => context.newPage()));
    const guesses = await Promise.all(modes.map(async (mode) => misses(await answerOf(mode, day), 3)));
    await Promise.all(modes.map((mode, i) => pages[i].goto(ROUTES.pt[mode])));

    for (let n = 0; n < 3; n++) {
      // Both answers are held and let go together, so the tabs save at once.
      const held = await Promise.all(
        pages.map(async (page, i) => {
          const reply = Promise.withResolvers<() => Promise<void>>();
          await page.route("**/v1/daily/guess", async (route) => {
            const response = await route.fetch();
            reply.resolve(() => route.fulfill({ response }));
          }, { times: 1 });
          await send(page, guesses[i][n]);
          return reply.promise;
        }),
      );
      await Promise.all(held.map((release) => release()));
      await Promise.all(pages.map((page, i) => expect(row(page, guesses[i][n])).toBeVisible()));
    }
    for (const [i, mode] of modes.entries()) {
      await expect.poll(async () => (await savedRound(pages[0], mode, day))?.guesses).toEqual(guesses[i]);
    }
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

  test("the next guess does not wait for the answer to the last, and they count in order", async ({ page }) => {
    const day = today();
    const guesses = misses(await answerOf("hotcold", day), 4);
    await page.goto(ROUTES.pt.hotcold);

    const answers = Promise.withResolvers<void>();
    const asked: string[] = [];
    await page.route("**/v1/daily/guess", async (route) => {
      asked.push(route.request().postDataJSON().guess);
      await answers.promise;
      await route.continue();
    });
    const field = page.getByRole("combobox", { name: t.guess.label });
    for (const id of guesses) {
      await send(page, id);
      await expect(field).toHaveValue("");
      await expect(page.getByRole("listitem").filter({ hasText: nameOf(id) })).toContainText(t.guess.waiting);
    }
    // The same country twice is one guess.
    await send(page, guesses[0]);
    await expect(page.getByRole("alert").filter({ hasText: t.guess.repeated })).toBeVisible();
    expect(asked).toEqual([guesses[0]]);

    answers.resolve();
    for (const id of guesses) await expect(row(page, id)).toBeVisible();
    expect(asked).toEqual(guesses);
    expect(await savedRound(page, "hotcold", day)).toMatchObject({ guesses, status: "playing" });
  });

  test("a guess that fails takes the ones waiting behind it along", async ({ page }) => {
    const day = today();
    const [first, second] = misses(await answerOf("hotcold", day), 2);
    await page.goto(ROUTES.pt.hotcold);
    const fail = Promise.withResolvers<void>();
    await page.route("**/v1/daily/guess", async (route) => {
      await fail.promise;
      await route.abort();
    }, { times: 1 });
    await send(page, first);
    await send(page, second);
    fail.resolve();
    await expect(page.getByRole("alert").filter({ hasText: t.guess.offline })).toBeVisible();
    await expect(page.getByRole("combobox", { name: t.guess.label })).toHaveValue(nameOf(first));
    await expect(page.getByRole("listitem").filter({ hasText: t.guess.waiting })).toHaveCount(0);
    expect(await savedRound(page, "hotcold", day)).toBeNull();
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
  /** Opens a challenge thirty seconds before the midnight that began today. */
  async function openLastNight(page: Page, mode: DailyMode = "flag") {
    const now = new Date();
    await page.clock.install({ time: now.getTime() + msUntilNextDay(now) - 86_400_000 - 30_000 });
    await page.goto(ROUTES.pt[mode]);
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

  test("coming back to a round begun last night opens today's, and a guess left on its way counts for its own day", async ({ page }) => {
    const day = today();
    const [first, second] = misses(await answerOf("hotcold", day - 1), 2);
    await openLastNight(page, "hotcold");
    await guess(page, first);
    const answered = Promise.withResolvers<void>();
    await page.route("**/v1/daily/guess", async (route) => {
      await answered.promise;
      await route.continue();
    }, { times: 1 });
    await send(page, second);
    await expect(page.getByRole("listitem").filter({ hasText: nameOf(second) })).toContainText(t.guess.waiting);

    // Inside the game, so the page is kept.
    await page.getByRole("link", { name: `Geolarium, ${t.home}` }).click();
    await expect(page.getByRole("heading", { level: 1, name: t.hero })).toBeVisible();
    await page.clock.runFor(40_000);
    await page.getByRole("main").getByRole("link", { name: t.modes.hotcold.name }).click();
    await expect(page.getByText(t.hotcold.empty)).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: nameOf(second) })).toHaveCount(0);

    // Neither the guess still waiting nor its answer touches the new round, which can take the same country.
    await guess(page, second);
    answered.resolve();
    await expect.poll(async () => (await savedRound(page, "hotcold", day - 1))?.guesses).toEqual([first, second]);
    expect(await savedRound(page, "hotcold", day)).toMatchObject({ guesses: [second], status: "playing" });
  });
});

test.describe("signed in", () => {
  test("a round begun on one device goes on and ends on another", async ({ browser, player }) => {
    const day = today();
    const answer = await answerOf("hotcold", day);
    const [first, second] = misses(answer, 2);

    const phone = await player.device(browser);
    await phone.goto(ROUTES.pt.hotcold);
    await guess(phone, first);

    const laptop = await player.device(browser);
    await laptop.goto(ROUTES.pt.hotcold);
    await expect(row(laptop, first)).toBeVisible();
    await send(laptop, answer);
    await expect(result(laptop, t.result.won)).toBeVisible();

    // The phone still shows the round in play: its next guess finds it already won.
    await send(phone, second);
    await expect(result(phone, t.result.won)).toBeVisible();
    expect(await savedRound(phone, "hotcold", day)).toMatchObject({ target: answer, guesses: [first, answer], status: "won" });
  });

  test("a guess whose answer was lost shows its clue when sent again", async ({ browser, player }) => {
    const day = today();
    const answer = await answerOf("hotcold", day);
    const [first, second] = misses(answer, 2);
    const page = await player.device(browser);
    await page.goto(ROUTES.pt.hotcold);
    await guess(page, first);

    // The server takes the guess, and the network drops the answer.
    const taken = Promise.withResolvers<number>();
    await page.route("**/v1/daily/guess", async (route) => {
      taken.resolve((await route.fetch()).status());
      await route.abort();
    }, { times: 1 });
    await send(page, second);
    expect(await taken.promise).toBe(200);
    await expect(page.getByRole("alert").filter({ hasText: t.guess.offline })).toBeVisible();
    await expect(row(page, second)).toHaveCount(0);

    const again = page.waitForResponse("**/v1/daily/guess");
    await guess(page, second);
    expect((await again).status()).toBe(409);
    const round = await savedRound(page, "hotcold", day);
    expect(round).toMatchObject({ guesses: [first, second], status: "playing" });
    expect(round?.clues?.[second].km).toBe(km(second, answer));
  });

  test("a hint whose answer was lost costs nothing more when asked for again", async ({ browser, player }) => {
    const day = today();
    const answer = await answerOf("flag", day);
    const page = await player.device(browser);
    await page.goto(ROUTES.pt.flag);
    const wrong = misses(answer, GUESS_LIMIT.flag + 1);
    for (const id of wrong.slice(0, -1)) await guess(page, id);

    // The server gives the hint, and the network drops the answer.
    const taken = Promise.withResolvers<number>();
    await page.route("**/v1/daily/hint", async (route) => {
      taken.resolve((await route.fetch()).status());
      await route.abort();
    }, { times: 1 });
    const hint = page.getByRole("button", { name: t.overtime.hint(HINT_COST) });
    await hint.click();
    expect(await taken.promise).toBe(200);
    await expect(page.getByRole("alert").filter({ hasText: t.guess.offline }).first()).toBeVisible();

    // The answer to a guess says a hint was taken, but not which.
    await guess(page, wrong.at(-1)!);
    await expect(page.getByRole("definition")).toHaveCount(0);

    await hint.click();
    await expect(page.getByRole("definition")).toHaveText(regionName("pt", getCountry(answer).subregion));
    expect(await savedRound(page, "flag", day)).toMatchObject({ hints: 1, status: "playing" });
  });

  test("a round in progress stays with its account when another signs in", async ({ page, player, friend }) => {
    const [first] = misses(await answerOf("flag", today()), 1);
    const signInAs = async (who: typeof player) => {
      const { session } = await who.signIn();
      await store(page, signedIn(session));
      await page.reload();
    };
    await page.goto(ROUTES.pt.flag);
    await signInAs(player);
    await guess(page, first);

    await signInAs(friend);
    await expect(page.getByRole("combobox")).toBeVisible();
    await expect(row(page, first)).toHaveCount(0);

    await signInAs(player);
    await expect(row(page, first)).toBeVisible();
  });

  // The server saw only the last guess: its short copy must not replace the whole round.
  test("a round begun signed out is synced whole", async ({ page, player }) => {
    const day = today();
    const answer = await answerOf("hotcold", day);
    const guesses = [...misses(answer, 2), answer];
    await page.goto(ROUTES.pt.hotcold);
    await guess(page, guesses[0]);
    await guess(page, guesses[1]);

    const { client, session } = await player.signIn();
    await store(page, signedIn(session));
    await page.reload();
    await expect(row(page, guesses[1])).toBeVisible();
    await send(page, answer);
    await expect(result(page, t.result.won)).toBeVisible();

    const synced = async () => (await client.from("daily_rounds").select("mode, day, round")).data;
    await expect
      .poll(synced)
      .toEqual([{ mode: "hotcold", day, round: expect.objectContaining({ target: answer, guesses, status: "won" }) }]);
    const state = await fetch(`${DAILY_URL}/v1/daily/state?mode=hotcold&day=${day}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    expect(await state.json()).toMatchObject({ unranked: true, guesses: [{ guess: answer }] });
  });
});
