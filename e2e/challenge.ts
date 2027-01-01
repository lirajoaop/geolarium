import { expect, type Locator, type Page } from "@playwright/test";
import { CONTENT } from "@/content";
import { dateKey, dayIndex } from "@/engine/daily";
import type { DailyMode } from "@/engine/types";
import { getCountry } from "@/lib/game-data";
import { DAILY_URL } from "./stack";

export const today = () => dayIndex(dateKey(new Date()));
export const nameOf = (id: string) => getCountry(id).name.pt;

/** Phones on their side, from the smallest to a wide one. */
export const SIDEWAYS = [[568, 320], [640, 360], [740, 360], [844, 390], [915, 412]];

/** The day's answer, learned the way any anonymous player can: by giving up. */
export async function answerOf(mode: DailyMode, day: number): Promise<string> {
  const response = await fetch(`${DAILY_URL}/v1/daily/giveup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode, day }),
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { target: string }).target;
}

/** `n` countries that are not the answer. */
export function misses(answer: string, n: number): string[] {
  return ["FRA", "JPN", "AUS", "CAN", "ZAF", "IND", "NOR", "CHL", "EGY", "MEX", "ITA", "KEN", "PER"].filter((id) => id !== answer).slice(0, n);
}

/** The whole cold to hot scale shows under the globe, as the guesses scroll and back at the top of the page. */
export async function expectScaleInView(page: Page) {
  const scale = page.getByText(CONTENT.pt.hotcold.legendCold, { exact: true });
  for (const top of [150, 0]) {
    await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), top);
    // A short list scrolls less than that, but far enough to take a stage left behind off the screen.
    if (top > 0) await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(60);
    await expect(scale).toBeInViewport({ ratio: 1 });
  }
}

/** On a phone on its side, the whole picture stays beside the end of the round, from the outcome down to the country sheet. */
export async function expectPictureFollows(page: Page, outcome: string, country: string) {
  const picture = page.locator("main canvas, main figure").first();
  const heading = page.getByRole("heading", { name: outcome });
  // The page glides back to the start of the result, wherever the round ended.
  await expect(heading).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => Math.abs((await picture.boundingBox())!.y - 8)).toBeLessThanOrEqual(2);
  for (const part of [heading, page.getByRole("heading", { name: country }).last(), page.getByRole("link", { name: CONTENT.pt.fact.more })]) {
    await part.evaluate((element) => {
      // The player's finger, which ends the gliding: the page would check its place again and go back.
      window.dispatchEvent(new Event("touchmove"));
      element.scrollIntoView({ block: "center", behavior: "instant" });
    });
    await expect(part).toBeInViewport({ ratio: 1 });
    await expect(picture).toBeInViewport({ ratio: 1 });
    const [pictureBox, partBox] = [(await picture.boundingBox())!, (await part.boundingBox())!];
    expect(partBox.x).toBeGreaterThan(pictureBox.x + pictureBox.width);
  }
}

/** Types a country and sends it, without waiting for the answer. */
export async function send(page: Page, id: string) {
  await page.getByRole("combobox", { name: CONTENT.pt.guess.label }).fill(nameOf(id));
  await page.keyboard.press("Enter");
}

/** Touches where the element is, as a finger does: `tap()` may scroll the page before touching. */
export async function touch(target: Locator) {
  const { x, y, width, height } = (await target.boundingBox())!;
  await target.page().touchscreen.tap(x + width / 2, y + height / 2);
}
