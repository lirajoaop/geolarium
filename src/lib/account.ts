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
/** Rows per page when reading the server's copy (the API's `max_rows`). */
const PAGE = 1000;
/** Wait after a change before syncing, so a burst of answers goes in one push. */
const DEBOUNCE_MS = 2000;

export type Account =
  | { status: "off" }
  | { status: "loading" }
  | { status: "signed-out" }
  | { status: "signed-in"; email: string; syncing: boolean; lastSync: number | null; failed: boolean };

let account: Account = { status: ACCOUNTS_ENABLED ? "loading" : "off" };
const listeners = new Set<() => void>();

function setAccount(next: Account) {
  account = next;
  listeners.forEach((l) => l());
}

export function useAccount(): Account {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => account,
    () => account,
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

let clientPromise: Promise<SupabaseClient> | null = null;

/** The Supabase client, loaded on first use so signed-out players never download it. */
function client(): Promise<SupabaseClient> {
  clientPromise ??= import("@supabase/supabase-js").then(({ createClient }) =>
    createClient(URL!, KEY!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "geolarium:auth" },
    }),
  );
  return clientPromise;
}

/** The server copy of the signed-in player, through the `push_progress` function and row-level security. */
function remoteFor(supabase: SupabaseClient): Remote {
  return {
    async push(events, rounds) {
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

async function syncStep() {
  if (account.status !== "signed-in" || !known) return;
  setAccount({ ...account, syncing: true });
  try {
    const supabase = await client();
    const result = await syncOnce(readProgress, known, remoteFor(supabase));
    // Signed out or into another account while this sync was on the way: its copy is not theirs.
    if (known?.owner !== result.known.owner) return;
    updateProgress((p) => mergeRemote(p, result.snapshot));
    known = result.known;
    writeJson(SYNC_KEY, known);
    if (account.status === "signed-in") setAccount({ ...account, syncing: false, failed: false, lastSync: Date.now() });
  } catch {
    // Offline or the server refused: everything stays local and the next trigger tries again.
    if (account.status === "signed-in") setAccount({ ...account, syncing: false, failed: true });
  }
}

/** Syncs a moment after local progress gains something the server lacks. */
function onProgressChange() {
  if (account.status !== "signed-in" || !known) return;
  const pending = pendingChanges(readProgress(), known);
  if (!pending.events.length && !pending.rounds.length) return;
  clearTimeout(timer);
  timer = setTimeout(() => void sync(), DEBOUNCE_MS);
}

const onWake = () => {
  if (document.visibilityState === "visible") void sync();
};

let stopWatching: (() => void) | null = null;

function watch() {
  if (stopWatching) return;
  const unsubscribe = subscribeProgress(onProgressChange);
  window.addEventListener("online", onWake);
  document.addEventListener("visibilitychange", onWake);
  stopWatching = () => {
    unsubscribe();
    window.removeEventListener("online", onWake);
    document.removeEventListener("visibilitychange", onWake);
    clearTimeout(timer);
    stopWatching = null;
  };
}

/** Starts syncing for a signed-in user: adopts this device's progress, then syncs. */
function begin(userId: string, email: string) {
  const previous = loadKnown();
  const start = startSync(previous, userId);
  if (start.resetLocal && previous) updateProgress((p) => dropSynced(p, previous));
  known = start.known;
  writeJson(SYNC_KEY, known);
  writeJson(SIGNED_IN_KEY, true);
  setAccount({ status: "signed-in", email, syncing: false, lastSync: null, failed: false });
  watch();
  void sync();
}

let started = false;

/** Called by every page. Loads the client only if this browser was signed in. */
export async function resumeAccount() {
  if (!ACCOUNTS_ENABLED || started) return;
  if (!readJson<boolean>(SIGNED_IN_KEY)) {
    setAccount({ status: "signed-out" });
    return;
  }
  started = true;
  try {
    const supabase = await client();
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    if (user) return begin(user.id, user.email ?? "");
    writeJson(SIGNED_IN_KEY, null);
  } catch {
    // The client could not load (offline): play on signed out and try again on the next page.
    started = false;
  }
  setAccount({ status: "signed-out" });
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

/** An auth failure that says nothing about the session: no network, or the server erred. */
function unreachable(error: { name?: string; status?: number }): boolean {
  return error.name === "AuthRetryableFetchError" || (error.status ?? 0) >= 500 || error.status === 0;
}

/**
 * Ends this browser's sign-in without the network, for a session the auth
 * server no longer honours. Progress stays here, and the next sign-in adopts it.
 */
async function expireSession() {
  stopWatching?.();
  known = null;
  writeJson(SIGNED_IN_KEY, null);
  setAccount({ status: "signed-out" });
  try {
    await (await client()).auth.signOut({ scope: "local" });
  } catch {
    // The stored session is already unusable.
  }
}

/**
 * A new access token after the server refused the current one. Null when the
 * session is gone, which also signs this browser out; throws
 * `SessionUnreachable` when the answer could not be had, so a network
 * failure is never mistaken for an expired session.
 */
export async function refreshedAccessToken(): Promise<string | null> {
  if (!ACCOUNTS_ENABLED || !readJson<boolean>(SIGNED_IN_KEY)) return null;
  try {
    const supabase = await client();
    const { data, error } = await supabase.auth.refreshSession();
    if (data.session) return data.session.access_token;
    if (error && unreachable(error)) throw new SessionUnreachable();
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

/** Signs in with the emailed code and starts syncing. */
export async function verifyCode(email: string, code: string): Promise<boolean> {
  try {
    const supabase = await client();
    const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
    if (error || !data.user) return false;
    started = true;
    begin(data.user.id, data.user.email ?? email);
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
  const supabase = await client();
  await supabase.auth.signOut({ scope: "local" });
  stopWatching?.();
  known = null;
  writeJson(SIGNED_IN_KEY, null);
  setAccount({ status: "signed-out" });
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
    await supabase.auth.signOut({ scope: "local" }).catch(() => {});
    stopWatching?.();
    known = null;
    writeJson(SYNC_KEY, null);
    writeJson(SIGNED_IN_KEY, null);
    setAccount({ status: "signed-out" });
    return true;
  } catch {
    return false;
  }
}
