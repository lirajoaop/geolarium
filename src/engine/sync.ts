import { deriveCards, isEvent, mergeEvents, type ProgressEvent } from "./events";
import type { PulledClimbs } from "./path-sync";
import { isRound, roundKey, withHints, type Progress, type SyncState } from "./progress";
import type { Round } from "./round";
import type { DailyMode } from "./types";

/**
 * Syncing progress with a server, offline first. The server keeps a copy of
 * the event log and of the finished daily rounds, and only ever adds rows.
 * One sync sends what the server lacks, reads what it stored since the last
 * read and merges that into the local progress by union. Everything is keyed by
 * id (or mode and day), so a retried or repeated sync changes nothing, and the
 * server's copy wins when two devices sent different versions of the same id.
 */

/** A finished daily round as the server stores it. */
export type RemoteRound = { mode: DailyMode; day: number; round: Round };

/** Rows of one player's server copy. */
export type Rows = { events: ProgressEvent[]; rounds: RemoteRound[] };

/** One read of the server copy, all from the same moment. */
export type Pulled = Rows & {
  /** Where the next read starts. It overlaps this one, for rows still being stored during it. */
  cursor: number;
  /** How many rows the server holds for the player, read or not. */
  total: number;
  /** The account's profile (see `profile.ts`): null if it has none, absent on a server from before profiles. */
  profile?: unknown;
  /** The daily climbs (see `path-sync.ts`), out of `rounds` and `total`. Absent on a server from before them. */
  climbs?: PulledClimbs;
};

/** The server answered a push by not storing it (the account is full, say). */
export class PushRefused extends Error {}

/**
 * The server, as the sync sees it. `push` must skip rows it already has, and
 * throw `PushRefused` when the server turned the rows down.
 */
export type Remote = {
  push(events: ProgressEvent[], rounds: RemoteRound[]): Promise<void>;
  /** What the server stored since a cursor, or everything. */
  pull(since: number | null): Promise<Pulled>;
};

/** Largest batch the server accepts in one push (see the `push_progress` migration). */
export const EVENT_BATCH = 500;
export const ROUND_BATCH = 100;

const MODES: readonly DailyMode[] = ["hotcold", "flag"];

function finishedRounds(progress: Progress): RemoteRound[] {
  return MODES.flatMap((mode) =>
    Object.entries(progress.daily[mode])
      .map(([day, round]) => ({ mode, day: Number(day), round }))
      // A bad key in an old save would make the server refuse the whole batch, every time.
      .filter(({ day, round }) => Number.isInteger(day) && day >= 0 && round.status !== "playing"),
  );
}

const keyOf = (r: RemoteRound) => roundKey(r.mode, r.day);

/** Events and finished rounds the server is not known to hold. Rounds in progress stay local. */
export function pendingChanges(progress: Progress): Rows {
  const ids = new Set(progress.sync?.events);
  const keys = new Set(progress.sync?.rounds);
  return {
    events: progress.events.filter((e) => ids.has(e.id)),
    rounds: finishedRounds(progress).filter((r) => keys.has(keyOf(r))),
  };
}

function isRemoteRound(v: unknown): v is RemoteRound {
  const r = v as RemoteRound;
  return (
    typeof v === "object" &&
    v !== null &&
    MODES.includes(r.mode) &&
    Number.isInteger(r.day) &&
    isRound(r.round) &&
    r.round.status !== "playing"
  );
}

/**
 * The local progress merged with the server's copy: the union of both logs,
 * with the server's event or round wherever both have the same id or day.
 * Cards are replayed from the merged log. Malformed rows are dropped.
 */
export function mergeRemote(progress: Progress, remote: Rows): Progress {
  const remoteEvents = remote.events.filter(isEvent);
  const remoteRounds = remote.rounds.filter(isRemoteRound).map((r) => ({ ...r, round: withHints(r.round) }));
  if (holdsAll(progress, remoteEvents, remoteRounds)) return progress;
  const events = mergeEvents(remoteEvents, progress.events);
  const daily = { hotcold: { ...progress.daily.hotcold }, flag: { ...progress.daily.flag } };
  for (const { mode, day, round } of remoteRounds) daily[mode][day] = round;
  return { ...progress, daily, events, cards: deriveCards(events) };
}

/** JSON with object keys sorted: Postgres reorders the keys of a jsonb value. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (typeof v === "object" && v !== null) {
    const entries = Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/** True when the local progress already has every remote row exactly as the server has it. */
function holdsAll(progress: Progress, events: readonly ProgressEvent[], rounds: readonly RemoteRound[]): boolean {
  const local = new Map(progress.events.map((e) => [e.id, e]));
  return (
    events.every((e) => local.has(e.id) && same(local.get(e.id), e)) &&
    rounds.every((r) => same(progress.daily[r.mode][r.day], r.round))
  );
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** What one sync did, for `applySync` to bring into the progress. */
export type SyncResult = {
  owner: string;
  /** The cursor it read from; null when it read everything. */
  since: number | null;
  pulled: Pulled;
  /** Set when the server turned the push down. What it did not store stays pending. */
  refused?: PushRefused;
};

/**
 * One sync: pushes what the server lacks, then reads what it stored since the
 * last read, even if the push was refused. The result is applied to the
 * progress as it is by then (the player may have answered meanwhile). Throws
 * if the network fails; trying again later is always safe.
 */
export async function syncOnce(progress: Progress, remote: Remote): Promise<SyncResult | null> {
  if (!progress.sync) return null;
  const { owner, cursor: since } = progress.sync;
  const refused = await pushPending(progress, remote);
  return { owner, since, pulled: await remote.pull(since), refused };
}

/** Pushes the pending rows in batches, up to the first the server refuses. */
async function pushPending(progress: Progress, remote: Remote): Promise<PushRefused | undefined> {
  const { events, rounds } = pendingChanges(progress);
  const eventBatches = chunks(events, EVENT_BATCH);
  const roundBatches = chunks(rounds, ROUND_BATCH);
  try {
    for (let i = 0; i < Math.max(eventBatches.length, roundBatches.length); i++) {
      await remote.push(eventBatches[i] ?? [], roundBatches[i] ?? []);
    }
  } catch (error) {
    if (error instanceof PushRefused) return error;
    throw error;
  }
}

/** Reads the whole server copy again, for a device that missed some of it (see `isComplete`). */
export async function readAll(owner: string, remote: Remote): Promise<SyncResult> {
  return { owner, since: null, pulled: await remote.pull(null) };
}

/** Rows of this progress the server is known to hold. */
const heldRows = (progress: Progress, sync: SyncState) =>
  progress.events.length - sync.events.length + finishedRounds(progress).length - sync.rounds.length;

/**
 * The progress after a sync: the rows read are merged in and, being on the
 * server (the ones just pushed included), are no longer pending. Progress of
 * another account by now is left as it is, and so is progress the sync brought
 * nothing to, unless it brought `otherNews`: the next read starts after it.
 */
export function applySync(progress: Progress, { owner, since, pulled }: SyncResult, otherNews = false): Progress {
  const { sync } = progress;
  if (sync?.owner !== owner) return progress;
  const merged = mergeRemote(progress, pulled);
  const ids = new Set(pulled.events.map((e) => e.id));
  const keys = new Set(pulled.rounds.map(keyOf));

  let next: SyncState;
  if (since === null) {
    // The whole copy says exactly what is missing from it.
    const events = merged.events.flatMap((e) => (ids.has(e.id) ? [] : e.id));
    const rounds = finishedRounds(merged).map(keyOf).filter((key) => !keys.has(key));
    next = { owner, cursor: pulled.cursor, events, rounds, skipped: 0 };
    next.skipped = pulled.total - heldRows(merged, next);
  } else {
    const events = sync.events.filter((id) => !ids.has(id));
    const rounds = sync.rounds.filter((key) => !keys.has(key));
    // Rows of the overlap come again on every read: alone they are no news, and moving the cursor would redraw.
    const stored = events.length + rounds.length < sync.events.length + sync.rounds.length;
    const news = otherNews || merged !== progress || stored;
    // The rows read start at `since`: they carry the cursor on only if everything before it is here.
    const carriesOn = news && sync.cursor !== null && sync.cursor >= since;
    next = { ...sync, cursor: carriesOn ? pulled.cursor : sync.cursor, events, rounds };
  }
  const unchanged =
    merged === progress &&
    next.cursor === sync.cursor &&
    next.skipped === sync.skipped &&
    next.events.length === sync.events.length &&
    next.rounds.length === sync.rounds.length;
  return unchanged ? progress : { ...merged, sync: next };
}

/**
 * True when the progress adds up to every row the server held at a sync just
 * applied. False means a read skipped rows, or the server lost some (restored
 * from a backup, say): `readAll` settles both.
 */
export function isComplete(progress: Progress, { owner, pulled }: SyncResult): boolean {
  const { sync } = progress;
  return sync?.owner !== owner || pulled.total - heldRows(progress, sync) === sync.skipped;
}

/**
 * The progress as `owner` signs in. Made signed out, or by the same account,
 * it joins the account. When the device last synced with another account, what
 * that account's server copy holds leaves first, so it stays with it, and so
 * do the rounds in progress.
 */
export function startSync(progress: Progress, owner: string): Progress {
  if (progress.sync?.owner === owner) return progress;
  const mine = progress.sync ? dropSynced(progress, progress.sync) : progress;
  const events = mine.events.map((e) => e.id);
  return { ...mine, sync: { owner, cursor: null, events, rounds: finishedRounds(mine).map(keyOf), skipped: 0 } };
}

/**
 * The progress set to read the whole copy again if rows were left out of it: a
 * version of the game newer than the one that read them may understand them.
 */
export function retrySkipped(progress: Progress): Progress {
  const { sync } = progress;
  return sync?.skipped && sync.cursor !== null ? { ...progress, sync: { ...sync, cursor: null } } : progress;
}

/** The progress of an erased account, free for the next one to adopt whole: there is no server copy of it any more. */
export function forgetAccount(progress: Progress): Progress {
  return progress.sync ? { ...progress, sync: undefined } : progress;
}

/**
 * The progress without what belongs to an account: only answers and finished
 * rounds its server copy lacks are left. A round in progress leaves too: the
 * daily server keeps it for that account, and its clues would help the next.
 */
function dropSynced(progress: Progress, sync: SyncState): Progress {
  const pending = pendingChanges(progress);
  const keys = new Set(sync.rounds);
  const keep = (mode: DailyMode) =>
    Object.fromEntries(
      Object.entries(progress.daily[mode]).filter(
        ([day, round]) => round.status !== "playing" && keys.has(roundKey(mode, Number(day))),
      ),
    );
  return {
    ...progress,
    daily: { hotcold: keep("hotcold"), flag: keep("flag") },
    events: pending.events,
    cards: deriveCards(pending.events),
  };
}
