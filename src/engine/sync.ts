import { deriveCards, isEvent, mergeEvents, type ProgressEvent } from "./events";
import { isRound, withHints, type Progress } from "./progress";
import type { Round } from "./round";
import type { DailyMode } from "./types";

/**
 * Syncing progress with a server, offline first. The server keeps a copy of
 * the event log and of the finished daily rounds, and only ever adds rows.
 * One sync sends what the server lacks, reads its copy back and merges it into
 * the local progress by union. Everything is keyed by id (or mode and day), so
 * a retried or repeated sync changes nothing, and the server's copy wins when
 * two devices sent different versions of the same id.
 */

/** A finished daily round as the server stores it. */
export type RemoteRound = { mode: DailyMode; day: number; round: Round };

/** Everything the server holds for one player. */
export type RemoteSnapshot = { events: ProgressEvent[]; rounds: RemoteRound[] };

/** The server, as the sync sees it. `push` must skip rows it already has. */
export type Remote = {
  push(events: ProgressEvent[], rounds: RemoteRound[]): Promise<void>;
  pull(): Promise<RemoteSnapshot>;
};

/** Which account the local progress belongs to, and what its server copy held at the last pull. */
export type SyncState = { owner: string; eventIds: string[]; roundKeys: string[] };

/** Largest batch the server accepts in one push (see the `push_progress` migration). */
export const EVENT_BATCH = 500;
export const ROUND_BATCH = 100;

export const roundKey = (mode: DailyMode, day: number) => `${mode}:${day}`;

const MODES: readonly DailyMode[] = ["hotcold", "flag"];

function finishedRounds(progress: Progress): RemoteRound[] {
  return MODES.flatMap((mode) =>
    Object.entries(progress.daily[mode])
      .map(([day, round]) => ({ mode, day: Number(day), round }))
      // A bad key in an old save would make the server refuse the whole batch, every time.
      .filter(({ day, round }) => Number.isInteger(day) && day >= 0 && round.status !== "playing"),
  );
}

/** Events and finished rounds the server is not known to hold. Rounds in progress stay local. */
export function pendingChanges(progress: Progress, known: SyncState): RemoteSnapshot {
  const ids = new Set(known.eventIds);
  const keys = new Set(known.roundKeys);
  return {
    events: progress.events.filter((e) => !ids.has(e.id)),
    rounds: finishedRounds(progress).filter((r) => !keys.has(roundKey(r.mode, r.day))),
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
export function mergeRemote(progress: Progress, remote: RemoteSnapshot): Progress {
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

/** What the server holds after a pull. */
export function knownFrom(owner: string, remote: RemoteSnapshot): SyncState {
  return {
    owner,
    eventIds: remote.events.map((e) => e.id),
    roundKeys: remote.rounds.map((r) => roundKey(r.mode, r.day)),
  };
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * One sync: pushes what the server lacks, then pulls its whole copy. Returns
 * the copy for the caller to merge into the progress as it is by then (the
 * player may have answered meanwhile), plus the new sync state. Throws if the
 * network fails; trying again later is always safe.
 */
export async function syncOnce(
  current: () => Progress,
  known: SyncState,
  remote: Remote,
): Promise<{ snapshot: RemoteSnapshot; known: SyncState }> {
  const pending = pendingChanges(current(), known);
  const eventBatches = chunks(pending.events, EVENT_BATCH);
  const roundBatches = chunks(pending.rounds, ROUND_BATCH);
  for (let i = 0; i < Math.max(eventBatches.length, roundBatches.length); i++) {
    await remote.push(eventBatches[i] ?? [], roundBatches[i] ?? []);
  }
  const snapshot = await remote.pull();
  return { snapshot, known: knownFrom(known.owner, snapshot) };
}

/**
 * Where syncing starts when `owner` signs in. Progress made signed out, or by
 * the same account, joins the account. When the device last synced with
 * another account, `resetLocal` asks the caller to `dropSynced` first, so
 * that account's progress stays with it.
 */
export function startSync(known: SyncState | null, owner: string): { known: SyncState; resetLocal: boolean } {
  if (known?.owner === owner) return { known, resetLocal: false };
  return { known: { owner, eventIds: [], roundKeys: [] }, resetLocal: known !== null };
}

/**
 * The progress without what an account's server copy already holds: only
 * answers and rounds made since its last sync are left, rounds in progress
 * included. Nothing is lost, the rest is safe on that account.
 */
export function dropSynced(progress: Progress, known: SyncState): Progress {
  const ids = new Set(known.eventIds);
  const keys = new Set(known.roundKeys);
  const events = progress.events.filter((e) => !ids.has(e.id));
  const keep = (mode: DailyMode) =>
    Object.fromEntries(Object.entries(progress.daily[mode]).filter(([day]) => !keys.has(roundKey(mode, Number(day)))));
  return { ...progress, daily: { hotcold: keep("hotcold"), flag: keep("flag") }, events, cards: deriveCards(events) };
}
