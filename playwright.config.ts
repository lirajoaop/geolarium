import { defineConfig, type Project } from "@playwright/test";
import { DAILY_PORT, DAILY_URL, SITE_PORT, SITE_URL, supabase, TURNSTILE_SITE_KEY } from "./e2e/stack";

/** The game on phones, also played in Safari's engine. */
const PHONE_TESTS = ["atlas.e2e.ts", "daily-phone.e2e.ts", "free-play.e2e.ts", "lobby.e2e.ts", "path.e2e.ts", "path-daily.e2e.ts", "path-peaks.e2e.ts", "practice.e2e.ts"];

/** What depends on the engine: the content policy and the phone layouts. Needs `npx playwright install firefox webkit`. */
const otherBrowsers: Project[] = [
  // Playwright has no phone emulation in Firefox.
  { name: "firefox", testMatch: "csp.e2e.ts", use: { browserName: "firefox" } },
  { name: "webkit", testMatch: ["csp.e2e.ts", ...PHONE_TESTS], use: { browserName: "webkit" } },
];

/** The site's production build in Chrome, playing against the Go service and the local Supabase. */
export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  // One player at a time: every request comes from the same address.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  // The time of each test, in CI too.
  reporter: "list",
  // On a busy machine the local Supabase can take several seconds to sign a player in or send an email.
  timeout: 120_000,
  expect: { timeout: 30_000 },
  // Under the 25 minutes the CI gives this step (ci.yml), build included: ended by that limit, it would not say why the tests before had failed.
  globalTimeout: process.env.CI ? 23 * 60_000 : undefined,
  use: {
    baseURL: SITE_URL,
    trace: "retain-on-failure",
  },
  projects: [
    // The Chrome already installed, so nothing is downloaded.
    { name: "chrome", use: { channel: "chrome" } },
    ...(process.env.E2E_ALL_BROWSERS ? otherBrowsers : []),
  ],
  webServer: [
    {
      command: "go run ./cmd/daily",
      cwd: "server",
      url: `${DAILY_URL}/healthz`,
      timeout: 180_000,
      env: {
        // Acts as the service's own role, so its grants are tested too.
        DATABASE_URL: `${supabase.DB_URL}?role=daily_server`,
        DAILY_SECRET: "end-to-end-tests-only-not-a-real-secret",
        SUPABASE_URL: supabase.API_URL,
        FLAGS_BASE_URL: `${SITE_URL}/flags`,
        ALLOWED_ORIGINS: SITE_URL,
        PORT: String(DAILY_PORT),
        // The players of every test share one address.
        RATE_LIMIT_BURST: "100000",
      },
    },
    {
      command: `npm run build && npx next start -p ${SITE_PORT}`,
      url: SITE_URL,
      timeout: 300_000,
      env: {
        NEXT_PUBLIC_DAILY_API_URL: DAILY_URL,
        NEXT_PUBLIC_SUPABASE_URL: supabase.API_URL,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: supabase.PUBLISHABLE_KEY,
        NEXT_PUBLIC_TURNSTILE_SITE_KEY: TURNSTILE_SITE_KEY,
      },
    },
  ],
});
