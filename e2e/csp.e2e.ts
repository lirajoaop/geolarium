import { expect, test, type Page } from "@playwright/test";
import { CONTENT, ROUTES } from "@/content";
import { encodeResult } from "@/engine/result-code";
import { DAILY_URL, supabase, TURNSTILE_TOKEN } from "./stack";

/** What the policy blocked on the page so far, as `directive address`. */
const blocked = (page: Page) => page.evaluate(() => (window as unknown as { blocked: string[] }).blocked);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const list: string[] = ((window as unknown as { blocked: string[] }).blocked = []);
    document.addEventListener("securitypolicyviolation", (e) => list.push(`${e.effectiveDirective} ${e.blockedURI}`));
  });
});

const shared = encodeResult({ mode: "flag", number: 1, won: true, levels: [4] });

for (const path of [...Object.values(ROUTES.pt), ...Object.values(ROUTES.en), `/r/${shared}`, `/en/r/${shared}`]) {
  test(`${path} works under the policy`, async ({ page }) => {
    await page.goto(path, { waitUntil: "networkidle" });
    await expect(page.getByRole("main")).toBeVisible();
    expect(await blocked(page)).toEqual([]);
  });
}

test("every page tells the browser what the game has no use for", async ({ request }) => {
  for (const path of [ROUTES.pt.lobby, `/r/${shared}`, "/flags/br.svg"]) {
    expect((await request.get(path)).headers()).toMatchObject({
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
      "permissions-policy": expect.stringContaining("camera=()"),
    });
  }
});

test("the challenge before a sign-in code runs under the policy", async ({ page }) => {
  const { account } = CONTENT.pt;
  await page.goto(ROUTES.pt.signin);
  await page.getByLabel(account.email).fill(`e2e-${crypto.randomUUID()}@example.com`);
  // The email itself is not this test's business: the answer comes without the auth server.
  const asked = page.waitForRequest("**/auth/v1/otp*");
  await page.route("**/auth/v1/otp*", (route) => route.fulfill({ json: {} }));
  await page.getByRole("button", { name: account.sendCode }).click();
  expect((await asked).postDataJSON().gotrue_meta_security.captcha_token).toBe(TURNSTILE_TOKEN);
  await expect(page.getByLabel(account.code)).toBeVisible();
  expect(await blocked(page)).toEqual([]);
});

test("requests, images and forms reach only the services of the site", async ({ page }) => {
  await page.goto(ROUTES.pt.lobby);
  const send = (url: string) => page.evaluate((url) => fetch(url, { mode: "no-cors" }).then(() => true, () => false), url);
  expect(await send(`${DAILY_URL}/healthz`)).toBe(true);
  expect(await send(`${supabase.API_URL}/auth/v1/health`)).toBe(true);
  expect(await blocked(page)).toEqual([]);

  // The same daily server under a name the policy does not list: it would answer.
  const elsewhere = DAILY_URL.replace("127.0.0.1", "localhost");
  expect(elsewhere).not.toBe(DAILY_URL);
  expect(await send(`${elsewhere}/healthz`)).toBe(false);
  await page.evaluate((url) => {
    new Image().src = `${url}/image`;
    navigator.sendBeacon(`${url}/beacon`, "session");
    const form = document.body.appendChild(document.createElement("form"));
    form.action = `${url}/form`;
    form.method = "post";
    try {
      form.submit();
    } catch {
      // Firefox throws when the policy blocks the form; the others only report it.
    }
  }, elsewhere);
  await expect
    .poll(async () => (await blocked(page)).map((entry) => entry.split(" ")[0]).sort())
    .toEqual(["connect-src", "connect-src", "form-action", "img-src"]);
});
