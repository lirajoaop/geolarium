"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useSyncExternalStore } from "react";
import {
  applyProfileRead,
  applyProfileSent,
  forgetProfileAccount,
  hasUnsentChoices,
  noteOffer,
  profileToSend,
  startProfileSync,
  type Profile,
  type ProfileRemote,
} from "@/engine/profile";
import { releasePathDays, type PathDays } from "@/engine/path-days";
import { hasEveryClimb, markSynced, mergeClimbs, pendingClimbs, type PulledClimbs, type RemoteClimb } from "@/engine/path-sync";
import {
  applySync,
  forgetAccount,
  isComplete,
  pendingChanges,
  PushRefused,
  readAll,
  retrySkipped,
  startSync,
  syncOnce,
  type Pulled,
  ROUND_BATCH,
  type Remote,
  type SyncResult,
} from "@/engine/sync";
import { claimDestination, forgetDestination } from "./after-sign-in";
import { SERVER_DAILY } from "./daily-url";
import { readPathDays, subscribePathDays, updatePathDays } from "./path-store";
import { readProfile, subscribeProfile, updateProfile } from "./profile";
import { readProgress, reloadProgress, subscribeProgress, updateProgress } from "./store";
import { currentDay } from "./today";

/**
 * Optional sign-in, and sync of the progress and the profile. Without the
 * Supabase variables the game has no account at all, and while signed out
 * nothing here loads the Supabase client: the game stays a static site that
 * saves in localStorage.
 */
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const ACCOUNTS_ENABLED = Boolean(URL && KEY);

/** Set while signed in, so pages know to load the client and resume syncing. */
const SIGNED_IN_KEY = "geolarium:signed-in";
/** Where the Supabase client keeps the session. */
const AUTH_KEY = "geolarium:auth";
/** Wait after a change before syncing, so a burst of answers goes in one push. */
const DEBOUNCE_MS = 2000;
/** How long signing out waits for the last sync: without an answer, the player leaves anyway. */
const SIGN_OUT_MS = 4000;
/** How long erasing the account waits for the last sync and, after it, for the server to confirm. */
const ERASE_MS = 10_000;
/** Coming back to a tab fires several events at once: they become one sync. */
export const WAKE_MS = 100;
/** Wait before a failed sync is tried again. It doubles with each failure, up to the longest. */
export const RETRY_MS = 10_000;
export const LONGEST_RETRY_MS = 5 * 60_000;
/** How long a sync goes without an answer before the player is told the server is out of reach. It goes on trying. */
const PATIENCE_MS = 8_000;

export type Account =
  | { status: "off" }
  | { status: "loading" }
  /** `ended`: the sign-in ended without a click in this tab (another tab, another device, an expired session). */
  | { status: "signed-out"; ended?: boolean }
  /**
   * `signIn`: a new number at each sign-in, even of the same email.
   * `failed`: why the last sync did not finish; "refused" when the server was read but did not take what is here.
   */
  | { status: "signed-in"; signIn: number; email: string; syncing: boolean; lastSync: number | null; failed: SyncFailure | false };

export type SyncFailure = "offline" | "refused";

let account: Account = { status: ACCOUNTS_ENABLED ? "loading" : "off" };
const listeners = new Set<() => void>();

function setAccount(next: Account) {
  account = next;
  listeners.forEach((l) => l());
}

/** The account as it is now, for code outside React. */
export const currentAccount = (): Account => account;

export function subscribeAccount(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useAccount = (): Account => useSyncExternalStore(subscribeAccount, currentAccount, currentAccount);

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

/**
 * Where a client keeps the session: this browser's storage, until the client
 * is let go. From then on it has a copy of its own, so a renewal it still had
 * on the way cannot remove or replace the session of the next sign-in.
 */
function sessionStore() {
  let own: Map<string, string> | null = null;
  return {
    storage: {
      getItem: (key: string) => (own ? (own.get(key) ?? null) : localStorage.getItem(key)),
      setItem: (key: string, value: string) => void (own ? own.set(key, value) : localStorage.setItem(key, value)),
      removeItem: (key: string) => void (own ? own.delete(key) : localStorage.removeItem(key)),
    },
    letGo(session: string | null) {
      own = new Map(session === null ? [] : [[AUTH_KEY, session]]);
    },
  };
}

type Connection = { client: Promise<SupabaseClient>; letGo: (session: string | null) => void };

/** The client in use. Each sign-in ends with its own. */
let connection: Connection | null = null;

function connect(): Connection {
  const { storage, letGo } = sessionStore();
  const opened: Connection = {
    letGo,
    client: import("@supabase/supabase-js")
      .then(({ createClient }) => {
        const supabase = createClient(URL!, KEY!, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: AUTH_KEY, storage },
          global: { fetch: authFetch },
        });
        // The client drops a session the auth server refused to renew. A session
        // stored by now is a newer sign-in from another tab, not the dropped one.
        supabase.auth.onAuthStateChange((event) => {
          if (event !== "SIGNED_OUT" || connection !== opened) return;
          if (account.status === "signed-in" && !storedUser()) close(true);
        });
        return supabase;
      })
      .catch((error) => {
        // Offline before the client was downloaded: the next call tries again.
        if (connection === opened) connection = null;
        throw error;
      }),
  };
  return opened;
}

/** The Supabase client, loaded on first use so signed-out players never download it. */
function client(): Promise<SupabaseClient> {
  connection ??= connect();
  return connection.client;
}

/**
 * Lets the client go, cut off from this browser's storage. With a `session`,
 * it first tells the server that the session is over, if it can be reached.
 */
function disconnect(session: string | null = null) {
  const left = connection;
  connection = null;
  if (!left) return;
  left.letGo(session);
  void left.client
    .then(async ({ auth }) => {
      if (session !== null) await auth.signOut({ scope: "local" }).catch(() => {});
      // A client still starting would set its timers again after being disposed of.
      await auth.initialize();
      await auth.dispose();
    })
    .catch(() => {});
}

type ClimbRemote = { pushClimbs(climbs: RemoteClimb[]): Promise<void> };

/**
 * The server copy of the signed-in player, through the `push_progress`,
 * `push_profile` and `pull_progress` functions and row-level security. The
 * client signs each request with the session stored by then, so a push first
 * makes sure it is still `owner`'s. `onAnswer` hears of each request the
 * server took.
 */
function remoteFor(supabase: SupabaseClient, owner: string, onAnswer: () => void): Remote & ClimbRemote & ProfileRemote {
  async function send(name: string, args: Record<string, unknown>): Promise<unknown> {
    if (storedUser()?.id !== owner) throw new Error("the account changed");
    const { data, error } = await supabase.rpc(name, args);
    // Only an answer from the database carries a code; a network failure has none.
    if (error) throw error.code ? new PushRefused(error.message) : error;
    onAnswer();
    return data;
  }
  return {
    async push(events, rounds) {
      await send("push_progress", { events, rounds });
    },
    async pushClimbs(climbs) {
      await send("push_progress", { events: [], rounds: climbs.map((climb) => ({ mode: "path", ...climb })) });
    },
    // Names the profile's own account: the database refuses it under the session of another.
    pushProfile: ({ owner, profile, onlyIfNone }) =>
      send("push_profile", { owner, profile, only_if_none: onlyIfNone }),
    async pull(since) {
      const { data, error } = await supabase.rpc("pull_progress", { since });
      if (error) throw error;
      onAnswer();
      return data as Pulled;
    },
  };
}

/** The account this tab is syncing with. */
let owner: string | null = null;
/** Counts the sign-ins that began or ended here, so an answer to an earlier one is told apart. */
let signIn = 0;
let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let retryMs = RETRY_MS;
/** The client to erase this sign-in's account with, once the last sync ends. Attempts made meanwhile share it. */
let preparing: Promise<SupabaseClient> | null = null;
/** This sign-in's request to erase the account, while it has no answer. */
let erasing: Promise<Erasure> | null = null;

/** False only when the browser knows it has no network; true promises nothing. */
const mayReach = () => navigator.onLine !== false;

/** Runs one sync at a time; a request while one runs queues one more. */
function sync(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  const mine = signIn;
  const run = (async () => {
    do {
      again = false;
      await syncStep();
    } while (signIn === mine && again);
  })().finally(() => {
    if (running === run) running = null;
  });
  running = run;
  return run;
}

/** Leaves behind the sync on the way: its answers are ignored, and the next one does not wait for it. */
function abandonSync() {
  signIn++;
  running = null;
  again = false;
  preparing = null;
  erasing = null;
  retryMs = RETRY_MS;
}

/** True until the auth server confirms the session, asked again whenever the player comes back. */
let unconfirmed = true;

async function syncStep() {
  if (account.status !== "signed-in" || !owner) return;
  const id = owner;
  const mine = signIn;
  // Another tab changed the account and this one was not told (restored by the Back button, say).
  if (storedUser()?.id !== id) return followOtherTab();
  /** False once this sign-in ended, or gave way to another account, while the sync was on the way. */
  const current = () => signIn === mine && storedUser()?.id === id;
  const report = (change: { failed: SyncFailure | false; lastSync?: number }) => {
    if (account.status === "signed-in" && current()) setAccount({ ...account, syncing: false, ...change });
  };
  // The client insists for half a minute before giving up on a lapsed token: without a network, say so at once.
  setAccount(mayReach() ? { ...account, syncing: true } : { ...account, syncing: false, failed: "offline" });
  let patience: ReturnType<typeof setTimeout> | undefined;
  const awaitAnswer = () => {
    clearTimeout(patience);
    patience = setTimeout(() => report({ failed: "offline" }), PATIENCE_MS);
  };
  const onAnswer = () => {
    awaitAnswer();
    if (account.status === "signed-in" && !account.syncing && current()) setAccount({ ...account, syncing: true });
  };
  awaitAnswer();
  try {
    // The database honours a token until it lapses, even after its session or account is gone.
    if (unconfirmed) {
      if (!(await confirmSession())) return;
      if (current()) onAnswer();
    }
    if (!current()) return;
    unconfirmed = false;
    const remote = remoteFor(await client(), id, onAnswer);
    // A tab still on a version without accounts saves the progress without its sync state.
    updateProgress((p) => startSync(p, id));
    updateProfile((p) => startProfileSync(p, id));
    const asked = readProfile();
    let result = await syncOnce(readProgress(), remote);
    if (!result || !current()) return;
    let { refused } = result;
    if (!bringIn(result)) {
      result = await readAll(id, remote);
      if (!current()) return;
      bringIn(result);
    }
    refused = (await pushClimbs(remote, id, result.pulled.climbs)) ?? refused;
    refused = (await syncProfile(remote, asked, result.pulled.profile)) ?? refused;
    if (refused) throw refused;
    report({ failed: false, lastSync: Date.now() });
    retryMs = RETRY_MS;
  } catch (error) {
    // The player signed out, or changed account, without waiting for this sync.
    if (signIn !== mine) return;
    // Everything stays local until a new try, unless the session is what failed.
    if (!(error instanceof SessionUnreachable)) await confirmSession().catch(() => {});
    report({ failed: error instanceof PushRefused ? "refused" : "offline" });
    syncIn(retryMs);
    retryMs = Math.min(retryMs * 2, LONGEST_RETRY_MS);
  } finally {
    clearTimeout(patience);
  }
}

/** Saves what a sync read. False when it skipped rows, and the whole copy must be read. */
function bringIn(result: SyncResult): boolean {
  const { climbs } = result.pulled;
  const before = readPathDays();
  if (climbs) updatePathDays((days) => mergeClimbs(days, climbs, result.since === null));
  const days = readPathDays();
  updateProgress((p) => applySync(p, result, days !== before));
  return isComplete(readProgress(), result) && (!climbs || hasEveryClimb(days, climbs.total));
}

/** Finished climbs for this device to send: while a day is open, that is up to the daily server. */
const climbsToSend = (days: PathDays) => pendingClimbs(days, SERVER_DAILY ? currentDay() : null);

/**
 * Sends the finished climbs the account's history lacks, apart from the rest
 * of the progress, and only climbs of account `id`. `history` is what the sync
 * just read of them, absent on a server that would refuse them. A refusal is
 * returned, not thrown.
 */
async function pushClimbs(remote: ClimbRemote, id: string, history: PulledClimbs | undefined): Promise<PushRefused | undefined> {
  const days = readPathDays();
  if (!history || days.owner !== id) return;
  const pending = climbsToSend(days);
  try {
    for (let i = 0; i < pending.length; i += ROUND_BATCH) {
      const batch = pending.slice(i, i + ROUND_BATCH);
      await remote.pushClimbs(batch);
      updatePathDays((now) => (now.owner === id ? markSynced(now, batch) : now));
    }
  } catch (error) {
    if (error instanceof PushRefused) return error;
    throw error;
  }
}

/**
 * Brings in the account's profile, read along with the progress, then sends
 * this device's if the account lacks it. `asked` is the profile as the sync
 * began. A refusal is returned, not thrown, like the one of the progress.
 */
async function syncProfile(remote: ProfileRemote, asked: Profile, copy: unknown): Promise<PushRefused | undefined> {
  updateProfile((p) => applyProfileRead(p, asked, copy));
  const push = profileToSend(readProfile(), copy);
  if (!push) return;
  updateProfile((p) => noteOffer(p, push));
  const sent = readProfile();
  try {
    const stored = await remote.pushProfile(push);
    updateProfile((p) => applyProfileSent(p, sent, stored));
  } catch (error) {
    if (error instanceof PushRefused) return error;
    throw error;
  }
}

/** Syncs a moment after local progress gains something the server lacks. */
function onProgressChange() {
  const progress = readProgress();
  const pending = pendingChanges(progress);
  // Without this account's sync state nothing is listed as pending: the sync puts it back.
  if (progress.sync?.owner === owner && !pending.events.length && !pending.rounds.length) return;
  syncIn(DEBOUNCE_MS);
}

/** The same for the daily climbs. */
function onClimbsChange() {
  if (climbsToSend(readPathDays()).length) syncIn(DEBOUNCE_MS);
}

/** The same for the profile. */
function onProfileChange() {
  const profile = readProfile();
  if (profile.sync?.owner === owner && !hasUnsentChoices(profile)) return;
  syncIn(DEBOUNCE_MS);
}

/** Syncs right away, and waits for it to end, well or not. */
export const syncNow = (): Promise<void> => sync();

function syncIn(ms: number) {
  clearTimeout(timer);
  timer = setTimeout(() => void sync(), ms);
}

const onWake = () => {
  if (document.visibilityState !== "visible") return;
  unconfirmed = true;
  syncIn(WAKE_MS);
};

const onOffline = () => {
  if (account.status === "signed-in") setAccount({ ...account, syncing: false, failed: "offline" });
};

let stopWatching: (() => void) | null = null;

function watch() {
  if (stopWatching) return;
  const unsubscribe = [subscribeProgress(onProgressChange), subscribePathDays(onClimbsChange), subscribeProfile(onProfileChange)];
  window.addEventListener("online", onWake);
  window.addEventListener("offline", onOffline);
  window.addEventListener("focus", onWake);
  document.addEventListener("visibilitychange", onWake);
  stopWatching = () => {
    unsubscribe.forEach((stop) => stop());
    window.removeEventListener("online", onWake);
    window.removeEventListener("offline", onOffline);
    window.removeEventListener("focus", onWake);
    document.removeEventListener("visibilitychange", onWake);
    clearTimeout(timer);
    stopWatching = null;
  };
}

/** Starts syncing for a signed-in user: adopts this device's progress and profile, then syncs. */
function begin({ id, email }: User) {
  claimDestination(id);
  updateProgress((p) => retrySkipped(startSync(p, id)));
  // With none counted as skipped, the next sync reads the whole history again and may understand them.
  updatePathDays((days) => (days.skipped ? { ...days, skipped: undefined } : days));
  updateProfile((p) => startProfileSync(p, id));
  abandonSync();
  owner = id;
  unconfirmed = true;
  writeJson(SIGNED_IN_KEY, true);
  setAccount({ status: "signed-in", signIn, email, syncing: false, lastSync: null, failed: false });
  watch();
  void sync();
}

/** Cuts this tab off from the account it was signed in to, with whatever is still on the way. */
function leave() {
  // The place to come back to was for this sign-in: the next one starts without it.
  forgetDestination();
  stopWatching?.();
  abandonSync();
  owner = null;
  disconnect();
}

/** Stops syncing and shows this browser signed out. Progress and profile stay here. */
function close(ended: boolean) {
  leave();
  writeJson(SIGNED_IN_KEY, null);
  setAccount({ status: "signed-out", ended });
}

/** True when another tab stored another account's session and this one still shows the last. */
function changedElsewhere(): boolean {
  const user = storedUser();
  return owner !== null && user !== null && user.id !== owner;
}

/** Follows what another tab did: signed out, signed in, or changed account. */
function followOtherTab() {
  const user = isSignedIn() ? storedUser() : null;
  if (account.status === "signed-in") {
    if (user?.id === owner) return;
    // Another account's sign-in is not this tab's to end, only to follow.
    if (!user) return close(true);
    leave();
  }
  if (!user) return;
  // That tab saved the progress as the new account's: adopting an older copy would bring the last one's back.
  reloadProgress();
  begin(user);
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
    // A null key means the whole storage was cleared. A change of account may
    // leave the flag as it was, which fires no event, but never the session.
    if (event.key === SIGNED_IN_KEY || event.key === AUTH_KEY || event.key === null) followOtherTab();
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

/**
 * The signed-in player's access token, for servers that validate it; null
 * when signed out or offline. Throws `SessionUnreachable` if another sign-in
 * began meanwhile, so a request of one player never goes out as another.
 */
export async function accessToken(): Promise<string | null> {
  if (!ACCOUNTS_ENABLED || !readJson<boolean>(SIGNED_IN_KEY)) return null;
  const mine = signIn;
  let token: string | null = null;
  try {
    const supabase = await client();
    const { data } = await supabase.auth.getSession();
    token = data.session?.access_token ?? null;
  } catch {
    // Offline: no token.
  }
  if (signIn === mine && changedElsewhere()) followOtherTab();
  if (signIn === mine) return token;
  // Ended, with nobody in its place: there is no token to give.
  if (!storedUser()) return null;
  throw new SessionUnreachable();
}

/**
 * Tells, from now on, whether another account took the place of the one of
 * this moment. A sign-in that only ended leaves its progress here, for its
 * late answers to be saved in.
 */
export function watchAccount(): () => boolean {
  const mine = owner ?? storedUser()?.id;
  return () => {
    const user = storedUser();
    return user !== null && user.id !== mine;
  };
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

/** Removes the session from this browser, at once. The server is told if it can be reached. */
function dropSession() {
  const session = readJson<object>(AUTH_KEY);
  writeJson(AUTH_KEY, null);
  disconnect(session && JSON.stringify(session));
}

/**
 * Ends sign-in number `mine`, whose session the auth server no longer
 * honours. Progress stays here, and the next sign-in adopts it.
 */
function expireSession(mine: number) {
  // Already over here: the answer came late.
  if (signIn !== mine || account.status !== "signed-in") return;
  // Another tab signed in to another account, or already dropped the session.
  if (storedUser()?.id !== owner) return followOtherTab();
  dropSession();
  close(true);
}

/**
 * Asks the auth server whether the session still stands. False when it is
 * gone, which also signs this browser out; throws `SessionUnreachable` when
 * the answer could not be had.
 */
async function confirmSession(): Promise<boolean> {
  const mine = signIn;
  let error: AuthFailure | null;
  try {
    ({ error } = await (await client()).auth.getUser());
  } catch {
    throw new SessionUnreachable();
  }
  if (signIn !== mine) return false;
  if (!error) return true;
  if (unreachable(error)) throw new SessionUnreachable();
  if (error.name !== "AuthSessionMissingError" && error.code !== "user_not_found") {
    // The token was refused, not the session (this device's clock is behind, say): a new one settles it.
    return (await refreshedAccessToken()) !== null;
  }
  expireSession(mine);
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
  const mine = signIn;
  try {
    const { auth } = await client();
    const { data, error } = await auth.refreshSession();
    if (signIn === mine && changedElsewhere()) followOtherTab();
    if (signIn !== mine) return null;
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
  expireSession(mine);
  return null;
}

/** "unverified": the auth server wants proof that a person is asking, and did not get a good one. */
export type CodeRequest = "sent" | "unverified" | "failed";

/**
 * Sends a 6-digit sign-in code by email. New emails get an account.
 * `captchaToken` is the proof from `solveChallenge`, when the site has one.
 */
export async function sendCode(email: string, captchaToken?: string): Promise<CodeRequest> {
  try {
    const supabase = await client();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true, ...(captchaToken && { captchaToken }) },
    });
    if (!error) return "sent";
    return error.code === "captcha_failed" ? "unverified" : "failed";
  } catch {
    return "failed";
  }
}

/**
 * Before another account signs in: the progress and the profile the last
 * account's server copy holds are about to leave this device (`startSync`,
 * `startProfileSync`). If that account was erased, that copy is gone and this
 * one must stay.
 */
async function keepErasedAccount(supabase: SupabaseClient, next: string) {
  const previous = readProgress().sync;
  if (!previous || previous.owner === next) return;
  const ask = () => supabase.rpc("account_exists", { account: previous.owner });
  let { data: exists, error } = await ask();
  // The code was spent by now, so one failure is not enough to ask the player for another.
  if (error) ({ data: exists, error } = await ask());
  if (error) throw error;
  if (!exists) forgetErased(previous.owner);
}

/** Keeps here, for the next account to adopt, what was synced with an account that no longer exists. */
function forgetErased(id: string) {
  updateProgress((p) => (p.sync?.owner === id ? forgetAccount(p) : p));
  updatePathDays((days) => (days.owner === id ? releasePathDays(days) : days));
  updateProfile((p) => (p.sync?.owner === id ? forgetProfileAccount(p) : p));
}

/** Signs in with the emailed code and starts syncing. */
export async function verifyCode(email: string, code: string): Promise<boolean> {
  try {
    const supabase = await client();
    const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
    if (error || !data.user) return false;
    const { id } = data.user;
    const mine = signIn;
    /** False once another tab signed in to another account: that session is not this code's to drop. */
    const current = () => signIn === mine && storedUser()?.id === id;
    try {
      await keepErasedAccount(supabase, id);
    } catch {
      if (!current()) return false;
      dropSession();
      // Another tab's account was on screen, and this code's session had replaced its own.
      if (owner) close(true);
      return false;
    }
    if (!current()) {
      followOtherTab();
      return owner === id;
    }
    begin({ id, email: data.user.email ?? email });
    return true;
  } catch {
    return false;
  }
}

/**
 * Ends sign-in number `mine`, of account `id`, because the player asked to.
 * A sign-in that took its place meanwhile, here or in another tab, stays.
 */
function endSignIn(mine: number, id: string | null) {
  if (signIn === mine) {
    const user = storedUser();
    if (!user || user.id === id) {
      dropSession();
      return close(false);
    }
    followOtherTab();
  }
  // Signed out by something else while the player waited: what they asked for needs no notice.
  if (account.status === "signed-out") setAccount({ status: "signed-out", ended: false });
}

/**
 * Sends what is left, if the server answers soon, then signs out of this browser.
 * Progress stays here and keeps playing offline; it joins the same account
 * again on the next sign-in.
 */
export async function signOut() {
  const mine = signIn;
  const id = owner;
  if (mayReach()) {
    let limit: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<void>((resolve) => (limit = setTimeout(resolve, SIGN_OUT_MS)));
    await Promise.race([sync().catch(() => {}), waited]);
    clearTimeout(limit);
  }
  endSignIn(mine, id);
}

/** "unconfirmed": the server was asked and may have erased the account, but its answer did not come. */
export type Erasure = "erased" | "unconfirmed" | "failed";

/** What `promise` gives, or `late` if it takes longer than `ms`. */
async function within<T, L>(ms: number, promise: Promise<T>, late: L): Promise<T | L> {
  let limit: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<L>((resolve) => (limit = setTimeout(() => resolve(late), ms)));
  try {
    return await Promise.race([promise, waited]);
  } finally {
    clearTimeout(limit);
  }
}

/** Runs the last sync before the account is erased, well or not, and gives the client to erase it with. */
function prepareErasure(): Promise<SupabaseClient> {
  const ready = client()
    .then(async (supabase) => {
      await sync().catch(() => {});
      return supabase;
    })
    .finally(() => {
      if (preparing === ready) preparing = null;
    });
  return ready;
}

/** Asks the server to erase account `id`. Whenever it confirms, sign-in number `mine` ends here. */
function requestErasure(supabase: SupabaseClient, mine: number, id: string): Promise<Erasure> {
  const reachable = mayReach();
  const request = (async (): Promise<Erasure> => {
    const { error } = await supabase.rpc("delete_account");
    // Only an answer from the database carries a code: without one, the account may be gone.
    if (error) return error.code || !reachable ? "failed" : "unconfirmed";
    forgetErased(id);
    endSignIn(mine, id);
    return "erased";
  })().finally(() => {
    if (erasing === request) erasing = null;
  });
  return request;
}

/**
 * Erases the account and everything the server holds for it, then signs out of
 * this browser. Progress and profile stay here, and the next account adopts them.
 * It answers within twice `ERASE_MS`; a confirmation that comes later still signs out.
 */
export async function deleteAccount(): Promise<Erasure> {
  const mine = signIn;
  const id = owner;
  if (!id) return "failed";
  try {
    // Asked again before the server answered: the request on the way serves both.
    if (!erasing) {
      // Held from the start: if another tab changes the account, this client is left without a session.
      preparing ??= prepareErasure();
      const supabase = await within(ERASE_MS, preparing, null);
      // The request is signed with the stored session, which another tab may have replaced without this one being told.
      if (signIn === mine && storedUser()?.id !== id) followOtherTab();
      // With that sync still on the way, this device may lack what only the server has.
      if (signIn !== mine || !supabase) return "failed";
      erasing ??= requestErasure(supabase, mine, id);
    }
    return await within(ERASE_MS, erasing, "unconfirmed");
  } catch {
    return "failed";
  }
}
