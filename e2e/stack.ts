import { execSync } from "node:child_process";

/** Where the tests run the site and the daily server, apart from the ports of development. */
export const SITE_PORT = 3100;
export const SITE_URL = `http://localhost:${SITE_PORT}`;
export const DAILY_PORT = 8788;
export const DAILY_URL = `http://127.0.0.1:${DAILY_PORT}`;

type Supabase = { API_URL: string; DB_URL: string; MAILPIT_URL: string; PUBLISHABLE_KEY: string; SECRET_KEY: string };

/** The command on the PATH (CI), else the one npx keeps. */
function status(): string {
  const run = (cli: string) => execSync(`${cli} status -o json`, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  try {
    return run("supabase");
  } catch {
    try {
      return run("npx supabase");
    } catch {
      throw new Error("The local Supabase is not running: start it with `npx supabase start` (see e2e/README.md).");
    }
  }
}

/** The local Supabase, asked once: the test workers inherit the answer. */
export const supabase = JSON.parse((process.env.E2E_SUPABASE ??= status())) as Supabase;
