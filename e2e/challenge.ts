import { expect, type Locator, type Page } from "@playwright/test";
import { CONTENT } from "@/content";
import { dateKey, dayIndex } from "@/engine/daily";
import type { DailyMode } from "@/engine/types";
import { getCountry } from "@/lib/game-data";
import { DAILY_URL } from "./stack";

export const today = () => dayIndex(dateKey(new Date()));
export const nameOf = (id: string) => getCountry(id).name.pt;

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
