import { test as base, type Browser, type Page } from "@playwright/test";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { SITE_URL, supabase, TURNSTILE_TOKEN } from "./stack";

const auth = { persistSession: false, autoRefreshToken: false };
export const admin = createClient(supabase.API_URL, supabase.SECRET_KEY, { auth });

/** A player with an account, erased with everything they own when the test ends. */
export class Player {
  constructor(
    readonly id: string,
    readonly email: string,
    private readonly password: string,
  ) {}

  /** A new session of the player, outside the site. */
  async signIn(): Promise<{ client: SupabaseClient; session: Session }> {
    const client = createClient(supabase.API_URL, supabase.PUBLISHABLE_KEY, { auth });
    const { data, error } = await client.auth.signInWithPassword({
      email: this.email,
      password: this.password,
      options: { captchaToken: TURNSTILE_TOKEN },
    });
    if (error) throw error;
    return { client, session: data.session };
  }

  /** A browser of its own, signed in as the player, with whatever else it has stored. */
  async device(browser: Browser, stored: Record<string, unknown> = {}): Promise<Page> {
    const { session } = await this.signIn();
    const localStorage = Object.entries({ ...signedIn(session), ...stored }).map(([name, value]) => ({
      name,
      value: JSON.stringify(value),
    }));
    const context = await browser.newContext({ storageState: { cookies: [], origins: [{ origin: SITE_URL, localStorage }] } });
    return context.newPage();
  }
}

/** What the site keeps in localStorage on a device that signed in (`src/lib/account.ts`). */
export const signedIn = (session: Session) => ({ "geolarium:auth": session, "geolarium:signed-in": true });

/** Writes to the page's localStorage. */
export const store = (page: Page, items: Record<string, unknown>) =>
  page.evaluate((items) => {
    for (const [key, value] of Object.entries(items)) localStorage.setItem(key, JSON.stringify(value));
  }, items);

/** Reads a value from the page's localStorage. */
export const stored = (page: Page, key: string) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), key);

/** A new account for the test, erased with its rows when it ends (`on delete cascade`). */
async function withPlayer(provide: (player: Player) => Promise<void>) {
  const email = `e2e-${crypto.randomUUID()}@example.com`;
  const password = crypto.randomUUID();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  await provide(new Player(data.user.id, email, password));
  await admin.auth.admin.deleteUser(data.user.id);
}

export const test = base.extend<{ player: Player; friend: Player }>({
  player: ({}, provide) => withPlayer(provide),
  friend: ({}, provide) => withPlayer(provide),
});
