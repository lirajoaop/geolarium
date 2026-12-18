import { describe, expect, it } from "vitest";
import { dailyEventId, type AnswerEvent, type ProgressEvent } from "./events";
import { appendEvent, cardKey, emptyProgress, saveDailyRound, type Progress } from "./progress";
import type { Round } from "./round";
import {
  dropSynced,
  EVENT_BATCH,
  knownFrom,
  mergeRemote,
  pendingChanges,
  roundKey,
  startSync,
  syncOnce,
  type Remote,
  type RemoteRound,
  type RemoteSnapshot,
  type SyncState,
} from "./sync";
import { stamp } from "./test-stamp";

const answer = (day: number, correct: boolean, countryId = "BRA", id = stamp().id): AnswerEvent => ({
  kind: "answer",
  id,
  at: day * 1000,
  day,
  countryId,
  facet: "flag",
  origin: "practice",
  correct,
});

const won: Round = { target: "BRA", guesses: ["ARG", "BRA"], status: "won", hints: 0 };
const lost: Round = { target: "BRA", guesses: ["ARG", "CHL", "PER", "URY", "PRY", "BOL"], status: "lost", hints: 0 };

const withEvents = (...events: ProgressEvent[]) => events.reduce(appendEvent, emptyProgress());

/** The server as the migration defines it: rows are inserted once and never changed. */
function fakeServer() {
  const events = new Map<string, ProgressEvent>();
  const rounds = new Map<string, RemoteRound>();
  let pushes = 0;
  let failAfterNextPush = false;
  const remote: Remote = {
    async push(batch, roundBatch) {
      pushes++;
      for (const e of batch) if (!events.has(e.id)) events.set(e.id, structuredClone(e));
      for (const r of roundBatch) {
        const key = roundKey(r.mode, r.day);
        if (!rounds.has(key)) rounds.set(key, structuredClone(r));
      }
      if (failAfterNextPush) {
        failAfterNextPush = false;
        throw new Error("response lost");
      }
    },
    async pull() {
      return structuredClone({ events: [...events.values()], rounds: [...rounds.values()] });
    },
  };
  return {
    remote,
    events,
    rounds,
    pushCount: () => pushes,
    loseNextResponse: () => {
      failAfterNextPush = true;
    },
  };
}

/** A device: its local progress and what it knows the server holds. */
function device(owner = "user-1") {
  const state = { progress: emptyProgress(), known: { owner, eventIds: [], roundKeys: [] } as SyncState };
  return {
    state,
    play(update: (p: Progress) => Progress) {
      state.progress = update(state.progress);
    },
    async sync(remote: Remote) {
      const result = await syncOnce(() => state.progress, state.known, remote);
      state.progress = mergeRemote(state.progress, result.snapshot);
      state.known = result.known;
    },
  };
}

const snapshot = (events: ProgressEvent[], rounds: RemoteRound[] = []): RemoteSnapshot => ({ events, rounds });

describe("mergeRemote", () => {
  it("keeps the union of both logs and replays the cards from it", () => {
    const local = withEvents(answer(1, true, "BRA"));
    const merged = mergeRemote(local, snapshot([answer(1, true, "ARG")]));
    expect(merged.events.map((e) => e.countryId).sort()).toEqual(["ARG", "BRA"]);
    expect(Object.keys(merged.cards).sort()).toEqual([cardKey("ARG", "flag"), cardKey("BRA", "flag")]);
  });

  it("takes the server copy when both sides have the same event id", () => {
    const id = dailyEventId("flag", 7);
    const daily = (correct: boolean): AnswerEvent => ({ ...answer(7, correct, "BRA", id), origin: "daily" });
    const local = withEvents(daily(false));
    const merged = mergeRemote(local, snapshot([daily(true)]));
    expect(merged.events).toHaveLength(1);
    expect(merged.events[0]).toMatchObject({ id, correct: true });
    expect(merged.cards[cardKey("BRA", "flag")].box).toBe(2);
  });

  it("is idempotent: merging the same snapshot again changes nothing", () => {
    const local = saveDailyRound(withEvents(answer(1, true, "BRA")), "flag", 3, won, 10);
    const remote = snapshot([answer(2, false, "ARG")], [{ mode: "hotcold", day: 3, round: lost }]);
    const once = mergeRemote(local, remote);
    expect(mergeRemote(once, remote)).toEqual(once);
  });

  it("finishes a round in progress with the one the other device finished", () => {
    const playing: Round = { target: "BRA", guesses: ["ARG"], status: "playing", hints: 0 };
    const local = saveDailyRound(emptyProgress(), "flag", 5, playing, 10);
    const merged = mergeRemote(local, snapshot([], [{ mode: "flag", day: 5, round: won }]));
    expect(merged.daily.flag[5]).toEqual(won);
  });

  it("keeps finished rounds the server does not have yet", () => {
    const local = saveDailyRound(emptyProgress(), "flag", 5, won, 10);
    expect(mergeRemote(local, snapshot([])).daily.flag[5]).toEqual(won);
  });

  it("returns the same progress when the server adds nothing, so nothing redraws", () => {
    const local = saveDailyRound(withEvents(answer(1, true)), "flag", 2, won, 10);
    const remote = snapshot([...local.events], [{ mode: "flag", day: 2, round: won }]);
    expect(mergeRemote(local, remote)).toBe(local);
  });

  it("sees rows as the same whatever order the server gives their keys in", () => {
    const local = withEvents(answer(1, true));
    const reordered = Object.fromEntries(Object.entries(local.events[0]).reverse()) as unknown as ProgressEvent;
    expect(mergeRemote(local, snapshot([reordered]))).toBe(local);
  });

  it("drops malformed rows instead of breaking the game", () => {
    const bad = { events: [{ id: "x", kind: "nope" }], rounds: [{ mode: "flag", day: 1, round: { status: "won" } }] };
    const merged = mergeRemote(emptyProgress(), bad as unknown as RemoteSnapshot);
    expect(merged.events).toEqual([]);
    expect(merged.daily.flag).toEqual({});
  });
});

describe("pendingChanges", () => {
  it("lists events and finished rounds the server is not known to hold", () => {
    const sent = answer(1, true);
    const fresh = answer(2, true);
    let progress = withEvents(sent, fresh);
    progress = saveDailyRound(progress, "flag", 2, won, 10);
    progress = saveDailyRound(progress, "hotcold", 2, { ...won, status: "playing" }, 10);
    const known: SyncState = { owner: "u", eventIds: [sent.id], roundKeys: [] };
    const pending = pendingChanges(progress, known);
    expect(pending.events.map((e) => e.id).sort()).toEqual([fresh.id, dailyEventId("flag", 2)].sort());
    expect(pending.rounds).toEqual([{ mode: "flag", day: 2, round: won }]);
  });
});

describe("pendingChanges, guarding the push", () => {
  it("never sends a round whose day is not a valid index, so one bad save cannot block every sync", () => {
    const progress = saveDailyRound(emptyProgress(), "flag", 3, won, 10);
    progress.daily.flag["abc"] = won;
    progress.daily.flag["-1"] = won;
    expect(pendingChanges(progress, { owner: "u", eventIds: [], roundKeys: [] }).rounds.map((r) => r.day)).toEqual([3]);
  });
});

describe("syncOnce", () => {
  it("brings two devices that played offline to the same progress", async () => {
    const server = fakeServer();
    const phone = device();
    const laptop = device();
    phone.play((p) => appendEvent(p, answer(1, true, "BRA")));
    phone.play((p) => saveDailyRound(p, "flag", 1, won, 10));
    laptop.play((p) => appendEvent(p, answer(1, false, "JPN")));
    laptop.play((p) => saveDailyRound(p, "hotcold", 1, lost, 20));

    await phone.sync(server.remote);
    await laptop.sync(server.remote);
    await phone.sync(server.remote);

    expect(phone.state.progress).toEqual(laptop.state.progress);
    expect(phone.state.progress.events).toHaveLength(4);
    expect(Object.keys(phone.state.progress.cards)).toHaveLength(3);
  });

  it("keeps one result when both devices finished the same daily", async () => {
    const server = fakeServer();
    const phone = device();
    const laptop = device();
    phone.play((p) => saveDailyRound(p, "flag", 9, won, 10));
    laptop.play((p) => saveDailyRound(p, "flag", 9, lost, 20));

    await phone.sync(server.remote);
    await laptop.sync(server.remote);

    for (const { state } of [phone, laptop]) {
      expect(state.progress.daily.flag[9]).toEqual(won);
      expect(state.progress.events).toHaveLength(1);
      expect(state.progress.events[0]).toMatchObject({ id: dailyEventId("flag", 9), correct: true });
    }
  });

  it("is safe to retry when the server stored a push but the answer was lost", async () => {
    const server = fakeServer();
    const phone = device();
    phone.play((p) => appendEvent(p, answer(1, true)));
    server.loseNextResponse();
    await expect(phone.sync(server.remote)).rejects.toThrow("response lost");

    await phone.sync(server.remote);
    await phone.sync(server.remote);
    expect(server.events.size).toBe(1);
    expect(phone.state.progress.events).toHaveLength(1);
  });

  it("sends nothing when the server already has everything", async () => {
    const server = fakeServer();
    const phone = device();
    phone.play((p) => appendEvent(p, answer(1, true)));
    await phone.sync(server.remote);
    const pushes = server.pushCount();
    await phone.sync(server.remote);
    expect(server.pushCount()).toBe(pushes);
  });

  it("keeps an answer given while the sync was on the way", async () => {
    const server = fakeServer();
    const phone = device();
    phone.play((p) => appendEvent(p, answer(1, true, "BRA")));
    const result = await syncOnce(() => phone.state.progress, phone.state.known, server.remote);
    phone.play((p) => appendEvent(p, answer(1, true, "ARG")));
    phone.state.progress = mergeRemote(phone.state.progress, result.snapshot);
    phone.state.known = result.known;

    expect(phone.state.progress.events.map((e) => e.countryId).sort()).toEqual(["ARG", "BRA"]);
    expect(pendingChanges(phone.state.progress, phone.state.known).events.map((e) => e.countryId)).toEqual(["ARG"]);
  });

  it("sends a long log in batches the server accepts", async () => {
    const server = fakeServer();
    const batches: number[] = [];
    const remote: Remote = {
      push: async (events, rounds) => {
        batches.push(events.length);
        await server.remote.push(events, rounds);
      },
      pull: server.remote.pull,
    };
    const phone = device();
    phone.play(() => withEvents(...Array.from({ length: EVENT_BATCH + 20 }, (_, i) => answer(1, true, `C${i}`))));
    await phone.sync(remote);
    expect(batches).toEqual([EVENT_BATCH, 20]);
    expect(server.events.size).toBe(EVENT_BATCH + 20);
  });
});

describe("knownFrom", () => {
  it("records the ids and round keys a snapshot holds", () => {
    const e = answer(1, true);
    expect(knownFrom("u", snapshot([e], [{ mode: "flag", day: 4, round: won }]))).toEqual({
      owner: "u",
      eventIds: [e.id],
      roundKeys: [roundKey("flag", 4)],
    });
  });
});

describe("startSync", () => {
  it("adopts the progress on this device for its first account", () => {
    expect(startSync(null, "u1")).toEqual({ known: { owner: "u1", eventIds: [], roundKeys: [] }, resetLocal: false });
  });

  it("goes on from where the same account left off", () => {
    const known: SyncState = { owner: "u1", eventIds: ["a"], roundKeys: [] };
    expect(startSync(known, "u1")).toEqual({ known, resetLocal: false });
  });

  it("keeps all local progress for a new account once the deleted account's state is forgotten", () => {
    // Deleting an account clears its sync state, so the next sign-in does not strip what the dead account "had".
    const result = startSync(null, "u2");
    expect(result.resetLocal).toBe(false);
    const progress = withEvents(answer(1, true));
    expect(pendingChanges(progress, result.known).events).toHaveLength(1);
  });

  it("never hands one account's progress to another", () => {
    const known: SyncState = { owner: "u1", eventIds: ["a"], roundKeys: [] };
    expect(startSync(known, "u2")).toEqual({ known: { owner: "u2", eventIds: [], roundKeys: [] }, resetLocal: true });
  });
});

describe("dropSynced", () => {
  it("leaves only what the previous account's copy does not hold", () => {
    const synced = answer(1, true, "BRA");
    const after = answer(2, true, "ARG");
    let progress = saveDailyRound(withEvents(synced, after), "flag", 1, won, 10);
    progress = saveDailyRound(progress, "flag", 2, { ...won, status: "playing" }, 10);
    const known: SyncState = { owner: "u1", eventIds: [synced.id, dailyEventId("flag", 1)], roundKeys: [roundKey("flag", 1)] };

    const left = dropSynced(progress, known);
    expect(left.events.map((e) => e.countryId)).toEqual(["ARG"]);
    expect(Object.keys(left.cards)).toEqual([cardKey("ARG", "flag")]);
    expect(Object.keys(left.daily.flag)).toEqual(["2"]);
  });
});
