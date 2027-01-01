import { expect, type Page, type Request } from "@playwright/test";
import { CONTENT, INVITE_ROUTE, ROUTES } from "@/content";
import type { Locale } from "@/engine/types";
import { answerOf, misses, nameOf, send, today } from "./challenge";
import { signedIn, store, test } from "./player";

const t = CONTENT.pt;
const g = t.groups;
const profile = (nickname: string) => ({ "geolarium:profile": { nickname, gender: "neutral", title: null, seen: null } });

async function createGroup(page: Page, name: string, locale: Locale = "pt"): Promise<string> {
  const { groups } = CONTENT[locale];
  await page.goto(ROUTES[locale].groups);
  await expect(page.getByLabel(groups.groupName)).toBeAttached();
  // With a group already, the form is folded under it.
  const another = page.getByText(groups.another);
  if (await another.isVisible()) await another.click();
  await page.getByLabel(groups.groupName).fill(name);
  await page.getByRole("button", { name: groups.create }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  const code = await page.getByText(/^[2-9A-HJKMNP-Z]{8}$/).textContent();
  return code!;
}

/** A member's line on the board of today. */
const row = (page: Page, group: string, nickname: string, period = g.periods.day) =>
  page.getByRole("list", { name: g.boardLabel(group, period) }).locator("> li").filter({ hasText: nickname });

/** The daily server's requests about groups, and none of the site's pages. */
const groupRequests = (url: URL) => url.pathname.startsWith("/v1/groups");

const isList = (url: URL) => url.pathname === "/v1/groups";
const isRanking = (url: URL) => url.pathname.endsWith("/ranking");

/** Wins today's Hot/Cold after this many misses. */
async function win(page: Page, missed: number) {
  const answer = await answerOf("hotcold", today());
  await page.goto(ROUTES.pt.hotcold);
  for (const id of misses(answer, missed)) {
    await send(page, id);
    await expect(page.getByRole("combobox", { name: t.guess.label })).toHaveValue("");
  }
  await send(page, answer);
  await expect(page.getByRole("heading", { name: t.result.won, exact: true })).toBeVisible();
}

test("friends compare today's challenge, each after finishing it", async ({ browser, player, friend }) => {
  const mode = t.modes.hotcold.name;
  const ana = await player.device(browser, profile("Ana Lima"));
  const code = await createGroup(ana, "Turma da escola");
  await expect(ana.getByText(g.alone)).toBeVisible();

  // The friend has no nickname yet: the invite asks for one first.
  const bia = await friend.device(browser);
  await bia.goto(`${INVITE_ROUTE.pt}/${code}`);
  await expect(bia.getByRole("heading", { name: "Turma da escola" })).toBeVisible();
  await bia.getByLabel(t.profile.nickname, { exact: true }).fill("Bia Souza");
  await bia.keyboard.press("Enter");
  await bia.getByRole("button", { name: g.join }).click();
  await expect(bia).toHaveURL(ROUTES.pt.groups);
  await expect(row(bia, "Turma da escola", "Ana Lima")).toContainText(g.today.waiting);

  await win(ana, 5);
  await ana.goto(ROUTES.pt.groups);
  await expect(row(ana, "Turma da escola", "Ana Lima")).toContainText(/6 palpites, \d+ pontos/);

  // Bia still has the challenge ahead: she learns that Ana played, and nothing else.
  await bia.reload();
  await expect(row(bia, "Turma da escola", "Ana Lima")).toContainText(`${mode}: ${g.today.played}`);
  await expect(row(bia, "Turma da escola", "Ana Lima")).not.toContainText("palpites");
  await expect(bia.getByText(g.closed(mode))).toBeVisible();

  // There and back by the site's own links, which keep the board from before the round.
  await bia.getByRole("link", { name: g.play(mode) }).click();
  await send(bia, await answerOf("hotcold", today()));
  await expect(bia.getByRole("heading", { name: t.result.won, exact: true })).toBeVisible();
  await bia.goBack();
  await expect(bia.getByText(g.closed(mode))).toHaveCount(0);
  await expect(bia.getByText(g.closedElsewhere(mode))).toHaveCount(0);
  const lines = bia.getByRole("list", { name: g.boardLabel("Turma da escola", g.periods.day) }).locator("> li");
  await expect(lines).toHaveCount(2);
  await expect(lines.first()).toContainText("Bia Souza");
  await expect(lines.first()).toContainText("1 palpite,");
  await expect(lines.nth(1)).toContainText("6 palpites,");

  await bia.getByRole("button", { name: g.periods.week }).click();
  await expect(bia.getByText(g.weekNote)).toBeVisible();
  await expect(row(bia, "Turma da escola", "Ana Lima", g.periods.week)).toContainText(/2\D*Ana Lima\D*\d{3}/);
});

test("a board left on screen shows who joins, and who is removed from it, within a minute", async ({ browser, player, friend }) => {
  const ana = await player.device(browser, profile("Ana Lima"));
  await ana.clock.install();
  const code = await createGroup(ana, "Plantão");
  await expect(row(ana, "Plantão", "Ana Lima")).toBeVisible();

  const bia = await friend.device(browser, profile("Bia Souza"));
  await bia.clock.install();
  await bia.goto(ROUTES.pt.groups);
  await bia.getByLabel(g.code).fill(code);
  await bia.getByRole("button", { name: g.join }).click();
  await expect(row(bia, "Plantão", "Bia Souza")).toBeVisible();

  await expect(row(ana, "Plantão", "Bia Souza")).toHaveCount(0);
  await ana.clock.fastForward(60_000);
  await expect(row(ana, "Plantão", "Bia Souza")).toBeVisible();

  await ana.getByText(g.manage).click();
  await ana.getByRole("button", { name: g.remove("Bia Souza") }).click();
  const confirm = ana.getByRole("button", { name: g.removeConfirm, exact: true });
  // A request that fails leaves the keyboard on the button, to try again.
  const removal = (request: Request) => request.method() === "DELETE";
  await ana.route(groupRequests, (route) => (removal(route.request()) ? route.abort() : route.fallback()));
  await confirm.click();
  await expect(ana.getByRole("alert").filter({ hasText: g.failures.offline! })).toBeVisible();
  await expect(confirm).toBeFocused();
  await ana.unroute(groupRequests);

  // A player who goes elsewhere before the answer is left there.
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await ana.route(groupRequests, async (route) => {
    if (removal(route.request())) await held;
    await route.fallback();
  });
  await confirm.click();
  const week = ana.getByRole("button", { name: g.periods.week, exact: true });
  await week.focus();
  answer();
  await expect(row(ana, "Plantão", "Bia Souza")).toHaveCount(0);
  await expect(week).toBeFocused();
  await bia.clock.fastForward(60_000);
  await expect(bia.getByRole("heading", { name: g.emptyTitle })).toBeVisible();
});

test("whoever runs the group removes a member, and the old invite stops working", async ({ browser, player, friend }) => {
  const ana = await player.device(browser, profile("Ana Lima"));
  const code = await createGroup(ana, "Vizinhos");
  const bia = await friend.device(browser, profile("Bia Souza"));
  await bia.goto(ROUTES.pt.groups);
  await bia.getByLabel(g.code).fill(code.toLowerCase());
  await bia.getByRole("button", { name: g.join }).click();
  await expect(row(bia, "Vizinhos", "Bia Souza")).toBeVisible();
  const invite = await bia.context().newPage();
  await invite.goto(`${INVITE_ROUTE.pt}/${code}`);
  await expect(invite.getByRole("heading", { name: "Vizinhos" })).toBeVisible();

  await ana.reload();
  await ana.getByText(g.manage).click();
  await ana.getByRole("button", { name: g.remove("Bia Souza") }).click();
  await expect(ana.getByText(g.removeWarning("Bia Souza"))).toBeVisible();
  await ana.getByRole("button", { name: g.removeConfirm, exact: true }).click();
  await expect(row(ana, "Vizinhos", "Bia Souza")).toHaveCount(0);
  await expect(ana.getByRole("heading", { name: "Vizinhos", exact: true })).toBeFocused();
  await expect(ana.getByText(code)).toHaveCount(0);

  // The invite was open when its code was replaced: coming back to it says so.
  await invite.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(invite.getByRole("heading", { name: g.inviteGone })).toBeVisible();

  await bia.goto(`${INVITE_ROUTE.pt}/${code}`);
  await expect(bia.getByRole("heading", { name: g.inviteGone })).toBeVisible();
  // Coming back to the page does not ask for the dead code again.
  let asked = 0;
  bia.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/v1/invites/")) asked++;
  });
  await bia.evaluate(() => window.dispatchEvent(new Event("focus")));
  // Nothing to wait for: a request would have left well within this.
  await bia.waitForTimeout(1000);
  expect(asked).toBe(0);

  await ana.getByRole("button", { name: g.leave }).click();
  await expect(ana.getByText(g.leaveLast)).toBeVisible();
  await ana.getByRole("button", { name: g.leaveConfirm, exact: true }).click();
  await expect(ana.getByRole("heading", { name: g.emptyTitle })).toBeFocused();
});

test("an invite opened signed out is waiting after the sign-in", async ({ page, browser, player, friend }) => {
  const ana = await player.device(browser, profile("Ana Lima"));
  const code = await createGroup(ana, "Família");

  await page.goto(`${INVITE_ROUTE.pt}/${code}`);
  await expect(page.getByRole("heading", { name: g.inviteSignedOutTitle })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: g.signIn }).click();
  await expect(page.getByLabel(t.account.email)).toBeVisible();

  // The code by email is another test's business.
  const { session } = await friend.signIn();
  await store(page, signedIn(session));
  await page.reload();
  await page.getByRole("link", { name: t.account.toInvite }).click();
  await expect(page.getByRole("heading", { name: "Família" })).toBeVisible();
  // Opened, the invite is no longer offered.
  await page.goto(ROUTES.pt.signin);
  await expect(page.getByRole("link", { name: t.account.toProfile })).toBeVisible();
});

test("the groups fit from phones to desktops, with every button on one line", async ({ browser, player }) => {
  const long = "Geografia da turma do terceiro ano noite";
  const page = await player.device(browser, profile("Maximiliana Oliveira"));
  const code = await createGroup(page, long);
  await createGroup(await player.device(browser, profile("Maximiliana Oliveira")), "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW");

  for (const width of [320, 375, 412, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const locale of ["pt", "en"] as const) {
      const { groups } = CONTENT[locale];
      for (const path of [ROUTES[locale].groups, `${INVITE_ROUTE[locale]}/${code}`]) {
        await page.goto(path);
        await expect(page.getByRole("heading", { name: long, exact: true })).toBeVisible();
        if (path === ROUTES[locale].groups) {
          await page.getByText(groups.manage).click();
          await page.getByText(groups.another).click();
        }
        const broken = await page.getByRole("main").getByRole("button").evaluateAll((buttons) =>
          buttons
            .filter((button) => {
              const text = document.createRange();
              text.selectNodeContents(button);
              return new Set([...text.getClientRects()].map((r) => Math.round(r.top))).size > 1;
            })
            .map((button) => button.textContent),
        );
        expect(broken, `${path} at ${width} px`).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} at ${width} px`).toBe(width);
      }
    }
  }
});

test("a round that could not be read is read once the network is back", async ({ browser, player }) => {
  const page = await player.device(browser);
  await page.route("**/v1/daily/state*", (route) => route.abort());
  const failed = page.waitForEvent("requestfailed", (request) => request.url().includes("/v1/daily/state"));
  await page.goto(ROUTES.pt.hotcold);
  await failed;
  await expect(page.getByText(g.counts)).toBeAttached();
  await expect(page.getByText(g.counts)).toBeHidden();
  await page.unroute("**/v1/daily/state*");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  // Sooner than the first timed retry, so the event is what brought the read.
  await expect(page.getByText(g.counts)).toBeVisible({ timeout: 5_000 });
});

test("before the first guess, the daily says whether the round will count", async ({ page, browser, player, friend }) => {
  const signedInPage = await player.device(browser);
  // The claim waits for the server to say what it holds of the round.
  const answer = Promise.withResolvers<void>();
  await signedInPage.route("**/v1/daily/state*", async (route) => {
    await answer.promise;
    await route.continue();
  });
  const asked = signedInPage.waitForRequest("**/v1/daily/state*");
  await signedInPage.goto(ROUTES.pt.hotcold);
  await asked;
  await expect(signedInPage.getByText(g.counts)).toBeAttached();
  await expect(signedInPage.getByText(g.counts)).toBeHidden();
  answer.resolve();
  await expect(signedInPage.getByText(g.counts)).toBeVisible();
  for (const mode of ["hotcold", "flag"] as const) {
    const [miss] = misses(await answerOf(mode, today()), 1);
    await signedInPage.goto(ROUTES.pt[mode]);
    // Flag keeps a second copy beside the picture, for a landscape screen without two columns.
    await expect(signedInPage.getByText(g.counts).filter({ visible: true })).toHaveCount(1);
    await send(signedInPage, miss);
    await expect(signedInPage.getByRole("listitem").filter({ hasText: nameOf(miss) })).toBeVisible();
    await expect(signedInPage.getByText(g.counts)).toHaveCount(0);

    for (const locale of ["pt", "en"] as const) {
      await page.goto(ROUTES[locale][mode]);
      const link = page.getByRole("link", { name: CONTENT[locale].groups.signInToCount });
      for (const width of [320, 375, 412, 768, 1024, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(link).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${locale} ${mode} at ${width} px`).toBe(width);
      }
    }
  }
  await page.goto(ROUTES.pt.hotcold);
  await page.getByRole("link", { name: g.signInToCount }).click();
  await expect(page.getByLabel(t.account.email)).toBeVisible();

  // The code by email is another test's business.
  const { session } = await friend.signIn();
  await store(page, signedIn(session));
  await page.reload();
  // The first sync redraws the page: past it, only the destination can change the button.
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: t.account.toChallenge }).click();
  await expect(page).toHaveURL(ROUTES.pt.hotcold);
  await expect(page.getByRole("combobox", { name: t.guess.label })).toBeVisible();
  // Back on the challenge, it is no longer offered: with the browser going back, or opening the page again.
  await page.goBack();
  await expect(page.getByRole("link", { name: t.account.toProfile })).toBeVisible();
  await page.goto(ROUTES.pt.signin);
  await expect(page.getByRole("link", { name: t.account.toProfile })).toBeVisible();
});

test("with the server out of reach, the group stays on screen under one notice, which reads it all again", async ({ browser, player }) => {
  const page = await player.device(browser, profile("Ana Lima"));
  const code = await createGroup(page, "Colegas");
  await expect(row(page, "Colegas", "Ana Lima")).toBeVisible();

  const failed = (wanted: (url: URL) => boolean) => page.waitForEvent("requestfailed", (request) => wanted(new URL(request.url())));
  /** The server goes away and the player comes back to the page, which reads it all again. */
  async function loseServer() {
    await page.route(groupRequests, (route) => route.abort());
    const both = Promise.all([failed(isList), failed(isRanking)]);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await both;
  }
  await loseServer();
  const main = page.getByRole("main");
  const board = main.getByRole("region", { name: "Colegas", exact: true });
  const alerts = main.getByRole("alert");
  const retry = main.getByRole("button", { name: g.retry });
  // The list of groups and the board are read apart and failed alike: one notice, above the board.
  await expect(alerts).toHaveText([g.failures.offline!]);
  await expect(retry).toHaveCount(1);
  await expect(board.getByRole("alert")).toHaveCount(0);
  await expect(row(page, "Colegas", "Ana Lima")).toBeVisible();
  await expect(board.getByText(code, { exact: true })).toBeVisible();

  await page.unroute(groupRequests);
  // The board is answered after the list: the notice does not move into it meanwhile.
  const held = Promise.withResolvers<void>();
  await page.route(isRanking, async (route) => {
    await held.promise;
    await route.continue();
  });
  const answered = page.waitForResponse((response) => isRanking(new URL(response.url())));
  await retry.press("Enter");
  await expect(alerts).toHaveCount(0);
  // The button went away with the focus, which goes to the group and not to the top of the page.
  const heading = board.getByRole("heading", { name: "Colegas", exact: true });
  await expect(heading).toBeFocused();
  held.resolve();
  await answered;
  await expect(alerts).toHaveCount(0);
  await expect(row(page, "Colegas", "Ana Lima")).toBeVisible();

  // This time only the list comes back, after the board failed again: the board says so itself.
  await page.unroute(isRanking);
  await loseServer();
  await expect(alerts).toHaveCount(1);
  await expect(board.getByRole("alert")).toHaveCount(0);
  const listHeld = Promise.withResolvers<void>();
  await page.route(isList, async (route) => {
    await listHeld.promise;
    await route.continue();
  });
  const boardFailed = failed(isRanking);
  await retry.click();
  await boardFailed;
  listHeld.resolve();
  await expect(board.getByRole("alert")).toHaveText(g.failures.offline!);
  await expect(alerts).toHaveCount(1);
  await page.unroute(groupRequests);
  await board.getByRole("button", { name: g.retry }).press("Enter");
  await expect(alerts).toHaveCount(0);
  await expect(heading).toBeFocused();

  // A button the player had already left takes the focus nowhere when it goes away.
  await loseServer();
  await expect(retry).toHaveCount(1);
  await retry.focus();
  await retry.blur();
  await page.unroute(groupRequests);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(alerts).toHaveCount(0);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(heading).not.toBeFocused();
});

test("a first read that fails shows only the message and the retry, which brings the group", async ({ browser, player }) => {
  const page = await player.device(browser, profile("Ana Lima"));
  const code = await createGroup(page, "Colegas");

  await page.route(groupRequests, (route) => route.abort());
  await page.reload();
  const main = page.getByRole("main");
  const retry = main.getByRole("button", { name: g.retry });
  await expect(main.getByRole("alert")).toHaveText([g.failures.offline!]);
  await expect(retry).toBeVisible();
  // Not read is not the same as having no group: neither a board nor the forms.
  await expect(page.getByRole("heading", { name: "Colegas", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: g.emptyTitle })).toHaveCount(0);
  await expect(page.getByLabel(g.groupName)).toHaveCount(0);

  await page.unroute(groupRequests);
  await retry.press("Enter");
  await expect(row(page, "Colegas", "Ana Lima")).toBeVisible();
  await expect(main.getByRole("alert")).toHaveCount(0);
  const heading = page.getByRole("heading", { name: "Colegas", exact: true });
  await expect(heading).toBeFocused();

  // The invite's retry leaves the focus on the group too, with no outline for who uses the mouse.
  const inviteRequests = (url: URL) => url.pathname.startsWith("/v1/invites/");
  await page.route(inviteRequests, (route) => route.abort());
  await page.goto(`${INVITE_ROUTE.pt}/${code}`);
  await expect(main.getByRole("alert")).toHaveText([g.failures.offline!]);
  await page.unroute(inviteRequests);
  await retry.click();
  await expect(heading).toBeFocused();
  expect(await heading.evaluate((element) => element.matches(":focus-visible"))).toBe(false);
});

test("another account signed in from another tab takes the group off the screen", async ({ browser, player, friend }) => {
  const page = await player.device(browser, profile("Ana Lima"));
  const code = await createGroup(page, "Primos");
  await expect(row(page, "Primos", "Ana Lima")).toBeVisible();
  const otherTab = await page.context().newPage();
  await otherTab.goto(ROUTES.pt.profile);
  await expect(otherTab.getByText(t.account.signedInAs(player.email))).toBeVisible();

  const { session } = await friend.signIn();
  await store(otherTab, signedIn(session));
  await expect(page.getByRole("heading", { name: g.emptyTitle })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Primos", exact: true })).toHaveCount(0);
  await expect(page.getByText(code)).toHaveCount(0);
});

test("the ranked notice gives way to the phone keyboard", async ({ browser }) => {
  const phone = { width: 375, height: 812 };
  // A touch phone with the page as Android's keyboard leaves it: much shorter than the screen.
  const context = await browser.newContext({ viewport: { width: 375, height: 420 }, screen: phone, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto(ROUTES.pt.hotcold);
  // What the site reads to tell that a keyboard is up (`src/lib/use-keyboard-room.ts`).
  expect(
    await page.evaluate(() => ({
      coarse: matchMedia("(pointer: coarse)").matches,
      screen: screen.height,
      shrunk: visualViewport!.height < screen.height * 0.75,
    })),
  ).toEqual({ coarse: true, screen: phone.height, shrunk: true });
  // With the globe in, the board is listening for the field.
  await expect(page.getByLabel(t.hotcold.globeLabel(0))).toBeVisible();

  const notice = page.getByRole("link", { name: g.signInToCount });
  const field = page.getByRole("combobox", { name: t.guess.label });
  await expect(notice).toBeVisible();
  await field.focus();
  await expect(notice).toBeHidden();
  // Resizing from here sets the screen along with the page: no keyboard, with the field still focused.
  await page.setViewportSize(phone);
  await expect(field).toBeFocused();
  await expect(notice).toBeVisible();
});
