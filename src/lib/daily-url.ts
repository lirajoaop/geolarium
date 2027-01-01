/**
 * The daily server. With its address set, the daily challenge is played
 * through it: the answer never reaches the browser. Without it the game keeps
 * the local daily of before, so the site works until the server is deployed.
 */
export const DAILY_API_URL = process.env.NEXT_PUBLIC_DAILY_API_URL?.replace(/\/$/, "");
export const SERVER_DAILY = Boolean(DAILY_API_URL);
