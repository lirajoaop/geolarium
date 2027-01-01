import { test as base, type Browser, type Page } from "@playwright/test";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { SITE_URL, supabase } from "./stack";

const auth = { persistSession: false, autoRefreshToken: false };
export const admin = createClient(supabase.API_URL, supabase.SECRET_KEY, { auth });

/** A player with an account, erased with everything they own when the test ends. */
export class Player {
  constructor(
    readonly id: string,
    readonly email: string,
  ) {}

  /** A new session of the player, outside the site, from a link of the admin: no captcha and no email. */
  async signIn(): Promise<{ client: SupabaseClient; session: Session }> {
    const client = createClient(supabase.API_URL, supabase.PUBLISHABLE_KEY, { auth });
    const link = await admin.auth.admin.generateLink({ type: "magiclink", email: this.email });
    if (link.error) throw link.error;
    const { data, error } = await client.auth.verifyOtp({ type: "magiclink", token_hash: link.data.properties.hashed_token });
    if (error) throw error;
    return { client, session: data.session! };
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
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (error) throw error;
  await provide(new Player(data.user.id, email));
  await admin.auth.admin.deleteUser(data.user.id);
}

export const test = base.extend<{ player: Player; friend: Player }>({
  player: ({}, provide) => withPlayer(provide),
  friend: ({}, provide) => withPlayer(provide),
});
