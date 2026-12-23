"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useSyncExternalStore } from "react";
import type { ProgressEvent } from "@/engine/events";
import {
  dropSynced,
  mergeRemote,
  pendingChanges,
  startSync,
  syncOnce,
  type Remote,
  type RemoteRound,
  type SyncState,
} from "@/engine/sync";
import { readProgress, subscribeProgress, updateProgress } from "./store";

/**
 * Optional sign-in and progress sync. Without the Supabase variables the game
 * has no account at all, and while signed out nothing here loads the Supabase
 * client: the game stays a static site that saves in localStorage.
 */
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const ACCOUNTS_ENABLED = Boolean(URL && KEY);

/** What the server held at the last sync, and for which account. */
const SYNC_KEY = "geolarium:sync";
/** Set while signed in, so pages know to load the client and resume syncing. */
const SIGNED_IN_KEY = "geolarium:signed-in";
/** Where the Supabase client keeps the session. */
const AUTH_KEY = "geolarium:auth";
/** Rows per page when reading the server's copy (the API's `max_rows`). */
const PAGE = 1000;
/** Wait after a change before syncing, so a burst of answers goes in one push. */
const DEBOUNCE_MS = 2000;
/** Coming back to a tab fires several events at once: they become one sync. */
const WAKE_MS = 100;
/** Wait before a failed sync is tried again. It doubles with each failure, up to the longest. */
const RETRY_MS = 10_000;
const LONGEST_RETRY_MS = 5 * 60_000;

export type Account =
  | { status: "off" }
  | { status: "loading" }
  /** `ended`: the sign-in ended without a click in this tab (another tab, another device, an expired session). */
  | { status: "signed-out"; ended?: boolean }
  | { status: "signed-in"; email: string; syncing: boolean; lastSync: number | null; failed: boolean };

let account: Account = { status: ACCOUNTS_ENABLED ? "loading" : "off" };
const listeners = new Set<() => void>();

function setAccount(next: Account) {
  account = next;
  listeners.forEach((l) => l());
}

/** The account as it is now, for code outside React. */
export const currentAccount = (): Account => account;

export function useAccount(): Account {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    currentAccount,
    currentAccount,
  );
}

function readJson<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or full storage: the next sync sends everything again, which is harmless.
  }
}

function isSyncState(v: unknown): v is SyncState {
  const s = v as SyncState;
  return (
    typeof v === "object" &&
    v !== null &&
    typeof s.owner === "string" &&
    Array.isArray(s.eventIds) &&
    Array.isArray(s.roundKeys)
  );
}

const loadKnown = (): SyncState | null => {
  const saved = readJson<unknown>(SYNC_KEY);
  return isSyncState(saved) ? saved : null;
};

type User = { id: string; email: string };

/** Who the stored session belongs to, read without the network or the client. */
function storedUser(): User | null {
  const user = readJson<{ user?: { id?: unknown; email?: string } }>(AUTH_KEY)?.user;
  return typeof user?.id === "string" ? { id: user.id, email: user.email ?? "" } : null;
}

/**
 * The client drops the session on any answer it does not take for an outage.
 * Too many requests, a paused project or a gateway's page say nothing about
 * the session, so they reach it as one.
 */
async function authFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, init);
  const url = input instanceof Request ? input.url : String(input);
  if (response.ok || !url.startsWith(`${URL}/auth/v1/`)) return response;
  const refusal = response.status < 500 && response.status !== 429;
  if (refusal && response.headers.get("Content-Type")?.includes("json")) return response;
  return new Response(null, { status: 503 });
}

let clientPromise: Promise<SupabaseClient> | null = null;

/** The Supabase client, loaded on first use so signed-out players never download it. */
function client(): Promise<SupabaseClient> {
  clientPromise ??= import("@supabase/supabase-js")
    .then(({ createClient }) => {
      const supabase = createClient(URL!, KEY!, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: AUTH_KEY },
        global: { fetch: authFetch },
      });
      // The client drops a session the auth server refused to renew. A session
      // stored by now is a newer sign-in from another tab, not the dropped one.
      supabase.auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT" && account.status === "signed-in" && !storedUser()) close(true);
      });
      return supabase;
    })
    .catch((error) => {
      // Offline before the client was downloaded: the next call tries again.
      clientPromise = null;
      throw error;
    });
  return clientPromise;
}

/**
 * The server copy of the signed-in player, through the `push_progress`
 * function and row-level security. The client signs each request with the
 * session stored by then, so a push first makes sure it is still `owner`'s.
 */
function remoteFor(supabase: SupabaseClient, owner: string): Remote {
  return {
    async push(events, rounds) {
      if (storedUser()?.id !== owner) throw new Error("the account changed");
      const { error } = await supabase.rpc("push_progress", { events, rounds });
      if (error) throw error;
    },
    async pull() {
      const events: ProgressEvent[] = [];
      const rounds: RemoteRound[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from("progress_events")
          .select("body")
          .order("created_at")
          .order("id")
          .range(from, from + PAGE - 1);
        if (error) throw error;
        events.push(...data.map((row) => row.body as ProgressEvent));
        if (data.length < PAGE) break;
      }
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from("daily_rounds")
          .select("mode, day, round")
          .order("mode")
          .order("day")
          .range(from, from + PAGE - 1);
        if (error) throw error;
        rounds.push(...(data as RemoteRound[]));
        if (data.length < PAGE) break;
      }
      return { events, rounds };
    },
  };
}

let known: SyncState | null = null;
let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let retryMs = RETRY_MS;

/** Runs one sync at a time; a request while one runs queues one more. */
function sync(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await syncStep();
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

/** True until the auth server confirms the session, asked again whenever the player comes back. */
let unconfirmed = true;

async function syncStep() {
  if (account.status !== "signed-in" || !known) return;
  const { owner } = known;
  // Another tab changed the account and this one was not told (restored by the Back button, say).
  if (storedUser()?.id !== owner) return followOtherTab();
  /** False once this sign-in ended, or gave way to another account, while the sync was on the way. */
  const current = () => account.status === "signed-in" && known?.owner === owner && storedUser()?.id === owner;
  const report = (change: { failed: boolean; lastSync?: number }) => {
    if (account.status === "signed-in" && current()) setAccount({ ...account, syncing: false, ...change });
  };
  setAccount({ ...account, syncing: true });
  try {
    // The database honours a token until it lapses, even after its session or account is gone.
    if (unconfirmed && !(await confirmSession())) return;
    if (!current()) return;
    unconfirmed = false;
    const result = await syncOnce(readProgress, known, remoteFor(await client(), owner));
    if (!current()) return;
    updateProgress((p) => mergeRemote(p, result.snapshot));
    known = result.known;
    writeJson(SYNC_KEY, known);
    report({ failed: false, lastSync: Date.now() });
    retryMs = RETRY_MS;
  } catch (error) {
    // Everything stays local until a new try, unless the session is what failed.
    if (!(error instanceof SessionUnreachable)) await confirmSession().catch(() => {});
    report({ failed: true });
    syncIn(retryMs);
    retryMs = Math.min(retryMs * 2, LONGEST_RETRY_MS);
  }
}

/** Syncs a moment after local progress gains something the server lacks. */
function onProgressChange() {
  if (account.status !== "signed-in" || !known) return;
  const pending = pendingChanges(readProgress(), known);
  if (!pending.events.length && !pending.rounds.length) return;
  syncIn(DEBOUNCE_MS);
}

function syncIn(ms: number) {
  clearTimeout(timer);
  timer = setTimeout(() => void sync(), ms);
}

const onWake = () => {
  if (document.visibilityState !== "visible") return;
  unconfirmed = true;
  syncIn(WAKE_MS);
};

let stopWatching: (() => void) | null = null;

function watch() {
  if (stopWatching) return;
  const unsubscribe = subscribeProgress(onProgressChange);
  window.addEventListener("online", onWake);
  window.addEventListener("focus", onWake);
  document.addEventListener("visibilitychange", onWake);
  stopWatching = () => {
    unsubscribe();
    window.removeEventListener("online", onWake);
    window.removeEventListener("focus", onWake);
    document.removeEventListener("visibilitychange", onWake);
    clearTimeout(timer);
    stopWatching = null;
  };
}

/** Starts syncing for a signed-in user: adopts this device's progress, then syncs. */
function begin({ id, email }: User) {
  const previous = loadKnown();
  const start = startSync(previous, id);
  if (start.resetLocal && previous) updateProgress((p) => dropSynced(p, previous));
  known = start.known;
  unconfirmed = true;
  writeJson(SYNC_KEY, known);
  writeJson(SIGNED_IN_KEY, true);
  setAccount({ status: "signed-in", email, syncing: false, lastSync: null, failed: false });
  watch();
  void sync();
}

/** Stops syncing and shows this browser signed out. Progress stays here. */
function close(ended: boolean) {
  stopWatching?.();
  known = null;
  writeJson(SIGNED_IN_KEY, null);
  setAccount({ status: "signed-out", ended });
}

/** Follows what another tab did: signed out, signed in, or changed account. */
function followOtherTab() {
  const user = isSignedIn() ? storedUser() : null;
  if (account.status === "signed-in") {
    if (user?.id === known?.owner) return;
    // Another account's sign-in is not this tab's to end, only to follow.
    if (!user) return close(true);
    stopWatching?.();
  }
  if (user) begin(user);
}

let started = false;

/**
 * Called by every page. A browser that was signed in still is, even offline:
 * the first sync loads the client and finds out whether the session stands.
 */
export function resumeAccount() {
  if (!ACCOUNTS_ENABLED || started) return;
  started = true;
  window.addEventListener("storage", (event) => {
    // A null key means the whole storage was cleared.
    if (event.key === SIGNED_IN_KEY || event.key === null) followOtherTab();
  });
  // A page restored by the Back button was not told of what happened meanwhile.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) followOtherTab();
  });
  const user = isSignedIn() ? storedUser() : null;
  if (user) begin(user);
  else if (isSignedIn()) close(true);
  else setAccount({ status: "signed-out" });
}

/** The signed-in player's access token, for servers that validate it; null when signed out or offline. */
export async function accessToken(): Promise<string | null> {
  if (!ACCOUNTS_ENABLED || !readJson<boolean>(SIGNED_IN_KEY)) return null;
  try {
    const supabase = await client();
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/** True on a device that signed in and has not signed out, whatever the state of its token. */
export function isSignedIn(): boolean {
  return ACCOUNTS_ENABLED && readJson<boolean>(SIGNED_IN_KEY) === true;
}

/** The session could not be checked: offline, or the auth server is down. It may still be good. */
export class SessionUnreachable extends Error {}

type AuthFailure = { name?: string; code?: string };

/** An auth failure that says nothing about the session (see `authFetch`). */
const unreachable = (error: AuthFailure) => error.name === "AuthRetryableFetchError";

/** Removes the session from this browser. The server is told when it can be reached. */
async function dropSession() {
  try {
    await (await client()).auth.signOut({ scope: "local" });
  } catch {
    // The client never loaded, so the session is still where it left it.
    writeJson(AUTH_KEY, null);
  }
}

/**
 * Ends this browser's sign-in, for a session the auth server no longer
 * honours. Progress stays here, and the next sign-in adopts it.
 */
async function expireSession() {
  close(true);
  await dropSession();
}

/**
 * Asks the auth server whether the session still stands. False when it is
 * gone, which also signs this browser out; throws `SessionUnreachable` when
 * the answer could not be had.
 */
async function confirmSession(): Promise<boolean> {
  let error: AuthFailure | null;
  try {
    ({ error } = await (await client()).auth.getUser());
  } catch {
    throw new SessionUnreachable();
  }
  if (!error) return true;
  if (unreachable(error)) throw new SessionUnreachable();
  if (error.name !== "AuthSessionMissingError" && error.code !== "user_not_found") {
    // The token was refused, not the session (this device's clock is behind, say): a new one settles it.
    return (await refreshedAccessToken()) !== null;
  }
  await expireSession();
  return false;
}

/**
 * A new access token after the server refused the current one. Null when the
 * session is gone, which also signs this browser out; throws
 * `SessionUnreachable` when the answer could not be had, so a network
 * failure is never mistaken for an expired session.
 */
export async function refreshedAccessToken(): Promise<string | null> {
  if (!isSignedIn()) return null;
  try {
    const { auth } = await client();
    const { data, error } = await auth.refreshSession();
    if (data.session) return data.session.access_token;
    if (error && unreachable(error)) throw new SessionUnreachable();
    if (error?.name === "AuthRefreshDiscardedError") {
      // Another tab renewed the session meanwhile: its token is the good one.
      const { data: stored } = await auth.getSession();
      if (stored.session) return stored.session.access_token;
    }
  } catch {
    throw new SessionUnreachable();
  }
  await expireSession();
  return null;
}

/** Sends a 6-digit sign-in code by email. New emails get an account. */
export async function sendCode(email: string): Promise<boolean> {
  try {
    const supabase = await client();
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    return !error;
  } catch {
    return false;
  }
}

/**
 * Before another account signs in: progress the last account's server copy
 * holds is about to leave this device (`dropSynced`). If that account was
 * erased, that copy is gone and this one must stay.
 */
async function keepErasedAccount(supabase: SupabaseClient, next: string) {
  const previous = loadKnown();
  if (!previous || previous.owner === next) return;
  const ask = () => supabase.rpc("account_exists", { account: previous.owner });
  let { data: exists, error } = await ask();
  // The code was spent by now, so one failure is not enough to ask the player for another.
  if (error) ({ data: exists, error } = await ask());
  if (error) throw error;
  if (!exists) writeJson(SYNC_KEY, null);
}

/** Signs in with the emailed code and starts syncing. */
export async function verifyCode(email: string, code: string): Promise<boolean> {
  try {
    const supabase = await client();
    const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
    if (error || !data.user) return false;
    try {
      await keepErasedAccount(supabase, data.user.id);
    } catch {
      await dropSession();
      return false;
    }
    begin({ id: data.user.id, email: data.user.email ?? email });
    return true;
  } catch {
    return false;
  }
}

/**
 * Sends what is left, then signs out of this browser. Progress stays here and
 * keeps playing offline; it joins the same account again on the next sign-in.
 */
export async function signOut() {
  await sync().catch(() => {});
  close(false);
  await dropSession();
}

/**
 * Erases the account and everything the server holds for it, then signs out of
 * this browser. Progress stays here, and the forgotten sync state lets the
 * next account adopt all of it. Returns false if the server did not confirm.
 */
export async function deleteAccount(): Promise<boolean> {
  try {
    await sync().catch(() => {});
    const supabase = await client();
    const { error } = await supabase.rpc("delete_account");
    if (error) return false;
    writeJson(SYNC_KEY, null);
    close(false);
    await dropSession();
    return true;
  } catch {
    return false;
  }
}
