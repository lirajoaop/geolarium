import type { Page } from "@playwright/test";

/** Waits until the buttons of a result take taps. They rest for a moment from when it is drawn, which on a busy machine is long after it has the focus. */
export const buttonRest = (page: Page) =>
  page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 1000)))));
