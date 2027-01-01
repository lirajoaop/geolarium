import { expect, type Page } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CONTENT, ROUTES } from "@/content";
import { admin, store, stored, test } from "./player";
import { supabase } from "./stack";

const t = CONTENT.pt.account;

/** Progress made on a device: one answer about Brazil's flag. */
const answer = { kind: "answer", id: "e2e-answer", at: 1, day: 1, countryId: "BRA", facet: "flag", origin: "practice", correct: true };
const progress = { "geolarium:progress": { version: 2, daily: { hotcold: {}, flag: {} }, events: [answer] } };

const answersOn = async (page: Page) => (await stored(page, "geolarium:progress")).events.map((e: { id: string }) => e.id);

/** The answers the server holds for the account signed in on a device. */
async function syncedFrom(page: Page): Promise<string[]> {
  const { access_token } = await stored(page, "geolarium:auth");
  const rows = await fetch(`${supabase.API_URL}/rest/v1/progress_events?select=id`, {
    headers: { apikey: supabase.PUBLISHABLE_KEY, Authorization: `Bearer ${access_token}` },
  });
  return ((await rows.json()) as { id: string }[]).map((row) => row.id);
}

/** The code in the last email sent to an address, read from the local mail server. */
async function codeSentTo(email: string): Promise<string> {
  let code: string | undefined;
  await expect
    .poll(async () => {
      const query = new URLSearchParams({ query: `to:${email}` });
      const { messages } = await (await fetch(`${supabase.MAILPIT_URL}/api/v1/search?${query}`)).json();
      if (!messages.length) return undefined;
      const { HTML } = await (await fetch(`${supabase.MAILPIT_URL}/api/v1/message/${messages[0].ID}`)).json();
      return (code = /<strong>(\d{6})<\/strong>/.exec(HTML)?.[1]);
    })
    .toBeDefined();
  return code!;
}

/** Signs in from the profile and comes back to it, as a player does. Returns the account's id. */
async function signInOn(page: Page, email: string): Promise<string> {
  await page.getByRole("link", { name: t.name, exact: true }).click();
  await page.getByLabel(t.email).fill(email);
  await page.getByRole("button", { name: t.sendCode }).click();
  await page.getByLabel(t.code).fill(await codeSentTo(email));
  await page.getByRole("button", { name: t.verify }).click();
  await page.getByRole("link", { name: t.toProfile }).click();
  await expect(page).toHaveURL(ROUTES.pt.profile);
  // Next.js keeps the page left behind, hidden, with the same texts: a reload leaves only the profile.
  await page.reload();
  await expect(page.getByText(t.signedInAs(email))).toBeVisible();
  return (await stored(page, "geolarium:auth")).user.id;
}

/** Chooses a nickname on the profile, as a player does. */
async function chooseNickname(page: Page, nickname: string) {
  await page.getByRole("button", { name: CONTENT.pt.profile.chooseNickname }).click();
  await page.getByLabel(CONTENT.pt.profile.nickname, { exact: true }).fill(nickname);
  await page.keyboard.press("Enter");
  await expect(page.getByText(nickname, { exact: true })).toBeVisible();
}

/** The nickname the server holds for the player signed in on a client. */
const nicknameOf = async (client: SupabaseClient): Promise<string | null> =>
  (await client.rpc("pull_progress", { since: null })).data.profile?.nickname ?? null;

/** The player looks at the page again after using something else. */
const comeBack = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));

/** The token this device holds lapsed while the site was closed. */
async function lapse(page: Page) {
  await store(page, { "geolarium:auth": { ...(await stored(page, "geolarium:auth")), expires_at: 1 } });
}

test("signing in with the emailed code sends the progress up, and signing out reaches the other tab", async ({ page, context }) => {
  const email = `e2e-${crypto.randomUUID()}@example.com`;
  await page.goto(ROUTES.pt.profile);
  await store(page, progress);
  await page.reload();
  const otherTab = await context.newPage();
  await otherTab.goto(ROUTES.pt.profile);
  await expect(otherTab.getByText(t.pitch)).toBeVisible();

  const id = await signInOn(page, email);
  try {
    await expect(otherTab.getByText(t.signedInAs(email))).toBeVisible();
    await expect.poll(() => syncedFrom(page)).toEqual([answer.id]);

    await otherTab.getByRole("button", { name: t.signOut }).click();
    await expect(otherTab.getByText(t.pitch)).toBeVisible();
    await expect(page.getByText(t.ended)).toBeVisible();
    expect(await stored(page, "geolarium:auth")).toBeNull();
    expect(await answersOn(page)).toEqual([answer.id]);
  } finally {
    await admin.auth.admin.deleteUser(id);
  }
});

test("no code is asked for when the challenge is blocked", async ({ page }) => {
  await page.route("https://challenges.cloudflare.com/**", (route) => route.abort());
  let asked = 0;
  page.on("request", (request) => {
    if (request.url().includes("/auth/v1/otp")) asked++;
  });
  for (const locale of ["pt", "en"] as const) {
    const { account } = CONTENT[locale];
    await page.goto(ROUTES[locale].signin);
    await page.getByLabel(account.email).fill("e2e-blocked@example.com");
    await page.getByRole("button", { name: account.sendCode }).click();
    await expect(page.getByText(account.unverified)).toBeVisible();
    await expect(page.getByRole("button", { name: account.sendCode })).toBeEnabled();
  }
  expect(asked).toBe(0);
});

test("the auth server refuses a request for a code without a token", async () => {
  const response = await fetch(`${supabase.API_URL}/auth/v1/otp`, {
    method: "POST",
    headers: { apikey: supabase.PUBLISHABLE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: `e2e-${crypto.randomUUID()}@example.com`, create_user: true }),
  });
  expect(response.status).toBe(400);
  expect((await response.json()).error_code).toBe("captcha_failed");
});

test("a session revoked elsewhere ends here when the player comes back", async ({ browser, player }) => {
  const page = await player.device(browser);
  await page.goto(ROUTES.pt.profile);
  await expect(page.getByText(/^Progresso sincronizado/)).toBeVisible();

  const { client } = await player.signIn();
  await client.auth.signOut({ scope: "global" });
  await comeBack(page);
  await expect(page.getByText(t.ended)).toBeVisible();
});

test("coming back brings only what other devices did meanwhile", async ({ browser, player }) => {
  const page = await player.device(browser, progress);
  await page.goto(ROUTES.pt.profile);
  await expect.poll(() => syncedFrom(page)).toEqual([answer.id]);
  await expect(page.getByText(/^Progresso sincronizado/)).toBeVisible();

  const { client } = await player.signIn();
  const elsewhere = { ...answer, id: "e2e-elsewhere", countryId: "ARG" };
  expect((await client.rpc("push_progress", { events: [elsewhere], rounds: [] })).error).toBeNull();

  const read = page.waitForRequest(`${supabase.API_URL}/rest/v1/rpc/pull_progress`);
  await comeBack(page);
  expect((await read).postDataJSON()).toEqual({ since: expect.any(Number) });
  await expect.poll(async () => (await answersOn(page)).sort()).toEqual([answer.id, elsewhere.id]);
});

test("a nickname chosen on one device shows on another", async ({ browser, player }) => {
  const { client } = await player.signIn();
  const laptop = await player.device(browser);
  await laptop.goto(ROUTES.pt.profile);
  await expect(laptop.getByText(/^Progresso sincronizado/)).toBeVisible();

  const phone = await player.device(browser);
  await phone.goto(ROUTES.pt.profile);
  await chooseNickname(phone, "Ana Lima");
  await expect.poll(() => nicknameOf(client)).toBe("Ana Lima");

  await comeBack(laptop);
  await expect(laptop.getByText("Ana Lima", { exact: true })).toBeVisible();
});

test("a nickname chosen without a network promises only what is true, and goes up when it is back", async ({ browser, player }) => {
  const { client } = await player.signIn();
  const page = await player.device(browser);
  await page.goto(ROUTES.pt.profile);
  await expect(page.getByText(/^Progresso sincronizado/)).toBeVisible();

  await page.context().setOffline(true);
  await expect(page.getByText(t.offline)).toBeVisible();
  await page.getByRole("button", { name: CONTENT.pt.profile.chooseNickname }).click();
  await expect(page.getByText(/^Fica salvo neste navegador e vai para a sua conta quando o perfil sincronizar\./)).toBeVisible();
  await page.getByRole("button", { name: CONTENT.pt.profile.cancel }).click();
  await chooseNickname(page, "Ana Lima");
  expect(await nicknameOf(client)).toBeNull();

  await page.context().setOffline(false);
  await expect.poll(() => nicknameOf(client)).toBe("Ana Lima");
});

test("signing in on a device with a nickname of its own brings the account's", async ({ browser, page, player }) => {
  // Before the rest: a session asked for right before the emailed code would count as another code in the same second.
  const { client } = await player.signIn();
  const phone = await player.device(browser);
  await phone.goto(ROUTES.pt.profile);
  await chooseNickname(phone, "Ana Lima");
  await expect.poll(() => nicknameOf(client)).toBe("Ana Lima");

  await page.goto(ROUTES.pt.profile);
  await chooseNickname(page, "Visita");
  await signInOn(page, player.email);
  await expect(page.getByText("Ana Lima", { exact: true })).toBeVisible();
  await expect(page.getByText("Visita", { exact: true })).toBeHidden();
  expect(await nicknameOf(client)).toBe("Ana Lima");
});

test("an account with no room left still receives what other devices did", async ({ browser, player }) => {
  const page = await player.device(browser);
  await page.goto(ROUTES.pt.profile);
  await expect(page.getByText(/^Progresso sincronizado/)).toBeVisible();

  // The database takes 20,000 rows per player.
  const { client } = await player.signIn();
  for (let batch = 0; batch < 40; batch++) {
    const events = Array.from({ length: 500 }, (_, i) => ({ ...answer, id: `e2e-${batch}-${i}` }));
    expect((await client.rpc("push_progress", { events, rounds: [] })).error).toBeNull();
  }
  await store(page, progress);
  await page.reload();
  await expect(page.getByText(t.refused)).toBeVisible();
  expect(await answersOn(page)).toHaveLength(20_001);
  expect(await answersOn(page)).toContain(answer.id);
});

test("the account card fits the narrowest phones while it syncs and when the server refuses", async ({ browser, player }) => {
  const page = await player.device(browser, progress);
  await page.setViewportSize({ width: 320, height: 700 });
  let silent = true;
  await page.route(`${supabase.API_URL}/rest/v1/rpc/**`, async (route) => {
    // While silent, the server never answers.
    if (silent) return;
    if (!route.request().url().endsWith("/push_progress")) return route.continue();
    // The answer when the account is full.
    await route.fulfill({ status: 400, headers: { "access-control-allow-origin": "*" }, json: { code: "54000", message: "refused" } });
  });
  for (const locale of ["pt", "en"] as const) {
    const { account } = CONTENT[locale];
    /** The card in a state: nothing in it may be cut or push the page sideways. */
    const expectFit = async (state: "syncing" | "refused") => {
      const card = page.getByRole("region", { name: account.trips[state], exact: true });
      await expect(card.getByText(account[state], { exact: true })).toBeVisible();
      const cut = await card.evaluate((section) => {
        const box = section.getBoundingClientRect();
        return [...section.querySelectorAll("div, h2, p, button")]
          .filter((el) => {
            const { left, right } = el.getBoundingClientRect();
            return left < box.left || right > box.right || el.scrollWidth > el.clientWidth + 1;
          })
          .map((el) => el.textContent);
      });
      expect(cut).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
      await card.screenshot({ path: test.info().outputPath(`${state}-${locale}.png`) });
    };

    silent = true;
    await page.goto(ROUTES[locale].profile);
    await expectFit("syncing");
    silent = false;
    await page.reload();
    await expectFit("refused");
  }
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

// The erased account's server copy is gone, so the progress must stay on the device and join the next account.
for (const [when, notice] of [
  ["the player comes back", comeBack],
  ["the site is opened after the token lapsed", async (page: Page) => (await lapse(page), page.reload())],
] as const) {
  test(`an account erased on another device ends here when ${when}`, async ({ browser, player }) => {
    const laptop = await player.device(browser, progress);
    await laptop.goto(ROUTES.pt.profile);
    await expect.poll(() => syncedFrom(laptop)).toEqual([answer.id]);

    const phone = await player.device(browser);
    await phone.goto(ROUTES.pt.profile);
    // From the keyboard, the focus goes to the question, back to the button, and to the question again.
    const erase = phone.getByRole("button", { name: t.delete, exact: true });
    const question = phone.getByRole("group", { name: t.delete });
    await erase.press("Enter");
    await expect(question).toBeFocused();
    await phone.getByRole("button", { name: t.deleteCancel }).press("Enter");
    await expect(erase).toBeFocused();
    await erase.press("Enter");
    await expect(question).toBeFocused();
    await phone.getByRole("button", { name: t.deleteConfirm }).click();
    await expect(phone.getByText(t.pitch)).toBeVisible();
    // The panel is still there, so the keyboard goes on from its title.
    await expect(phone.getByRole("heading", { name: t.trips.local })).toBeFocused();

    await notice(laptop);
    await expect(laptop.getByText(t.ended)).toBeVisible();

    const id = await signInOn(laptop, player.email);
    try {
      expect(id).not.toBe(player.id);
      await expect.poll(() => syncedFrom(laptop)).toEqual([answer.id]);
      expect(await answersOn(laptop)).toEqual([answer.id]);
    } finally {
      await admin.auth.admin.deleteUser(id);
    }
  });
}

test("a page restored by the Back button follows the sign-out made meanwhile", async ({ browser, player }) => {
  const page = await player.device(browser);
  await page.goto(ROUTES.pt.profile);
  await expect(page.getByText(t.signedInAs(player.email))).toBeVisible();

  // The other language is another document, so the first one is left behind or kept whole.
  await page.goto(ROUTES.en.profile);
  await page.getByRole("button", { name: CONTENT.en.account.signOut }).click();
  await expect(page.getByText(CONTENT.en.account.pitch)).toBeVisible();
  await page.goBack();
  await expect(page.getByText(t.signedInAs(player.email))).toBeHidden();
  await expect(page.getByRole("link", { name: t.name, exact: true })).toBeVisible();
});

test("losing the network with a lapsed token shows at once, not after the client gives up", async ({ browser, player }) => {
  const page = await player.device(browser);
  await page.goto(ROUTES.pt.profile);
  await expect(page.getByText(/^Progresso sincronizado/)).toBeVisible();

  await lapse(page);
  await page.context().setOffline(true);
  await comeBack(page);
  await expect(page.getByText(t.offline)).toBeVisible({ timeout: 5_000 });

  await page.context().setOffline(false);
  await expect(page.getByText(/^Progresso sincronizado/)).toBeVisible();
});

test("opening the site offline with a lapsed token does not sign the player out", async ({ browser, player }) => {
  const page = await player.device(browser);
  await page.goto(ROUTES.pt.profile);
  await expect(page.getByText(/^Progresso sincronizado/)).toBeVisible();

  await page.route(`${supabase.API_URL}/**`, (route) => route.abort());
  await lapse(page);
  await page.reload();
  await expect(page.getByText(t.signedInAs(player.email))).toBeVisible();
  await page.waitForEvent("requestfailed", (request) => request.url().includes("/auth/v1/token"));
  await expect(page.getByText(t.signedInAs(player.email))).toBeVisible();

  await page.unroute(`${supabase.API_URL}/**`);
  await expect(page.getByText(/^Progresso sincronizado/)).toBeVisible();
});
