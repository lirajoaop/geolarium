import { describe, expect, it } from "vitest";
import { dailyEventId, type AnswerEvent, type ProgressEvent } from "./events";
import { appendEvent, cardKey, emptyProgress, migrate, roundKey, saveDailyRound, serializeProgress, type Progress } from "./progress";
import type { Round } from "./round";
import {
  applySync,
  EVENT_BATCH,
  forgetAccount,
  isComplete,
  mergeRemote,
  pendingChanges,
  PushRefused,
  readAll,
  retrySkipped,
  startSync,
  syncOnce,
  type Remote,
  type RemoteRound,
  type Rows,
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

/** How far behind a read the server leaves the cursor (see the `pull_progress` migration). */
const OVERLAP = 600;

/**
 * The server as the migrations define it: rows are inserted once and never
 * changed, stamped when their transaction begins and seen once it commits.
 */
function fakeServer() {
  type Row = { at: number; event?: ProgressEvent; round?: RemoteRound };
  let clock = 10_000;
  const rows = new Map<string, Row>();
  const pushes: number[] = [];
  const reads: { since: number | null; rows: number }[] = [];
  let failAfterNextPush = false;
  let room = Infinity;

  function begin() {
    const at = clock;
    return {
      commit(events: ProgressEvent[], rounds: RemoteRound[] = []) {
        const added: [string, Row][] = [
          ...events.map((e): [string, Row] => [e.id, { at, event: structuredClone(e) }]),
          ...rounds.map((r): [string, Row] => [roundKey(r.mode, r.day), { at, round: structuredClone(r) }]),
        ];
        for (const [key, row] of added) if (!rows.has(key)) rows.set(key, row);
      },
    };
  }
  const remote: Remote = {
    async push(events, rounds) {
      pushes.push(events.length);
      if (rows.size + events.length + rounds.length > room) throw new PushRefused("full");
      begin().commit(events, rounds);
      if (failAfterNextPush) {
        failAfterNextPush = false;
        throw new Error("response lost");
      }
    },
    async pull(since) {
      const read = [...rows.values()].filter((row) => row.at >= (since ?? -Infinity));
      reads.push({ since, rows: read.length });
      return structuredClone({
        events: read.flatMap((row) => row.event ?? []),
        rounds: read.flatMap((row) => row.round ?? []),
        cursor: clock - OVERLAP,
        total: rows.size,
      });
    },
  };
  return {
    remote,
    rows,
    pushes,
    reads,
    begin,
    wait: (ms: number) => void (clock += ms),
    /** Lets the server hold only so many rows. */
    limit: (to: number) => void (room = to),
    loseNextResponse: () => void (failAfterNextPush = true),
  };
}

/** A device signed in to an account. */
function device(owner = "user-1") {
  const it = {
    progress: startSync(emptyProgress(), owner),
    play: (update: (p: Progress) => Progress) => void (it.progress = update(it.progress)),
    /** A sync as `account.ts` runs it. */
    async sync(remote: Remote) {
      const result = (await syncOnce(it.progress, remote))!;
      it.play((p) => applySync(p, result));
      if (isComplete(it.progress, result)) return;
      const all = await readAll(owner, remote);
      it.play((p) => applySync(p, all));
    },
    ids: () => it.progress.events.map((e) => e.id).sort(),
  };
  return it;
}

const snapshot = (events: ProgressEvent[], rounds: RemoteRound[] = []): Rows => ({ events, rounds });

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
    const merged = mergeRemote(emptyProgress(), bad as unknown as Rows);
    expect(merged.events).toEqual([]);
    expect(merged.daily.flag).toEqual({});
  });
});

describe("pendingChanges", () => {
  it("lists what was made since the last sync, and never a round in progress", async () => {
    const server = fakeServer();
    const phone = device();
    phone.play((p) => appendEvent(p, answer(1, true)));
    phone.play((p) => saveDailyRound(p, "flag", 1, won, 10));
    await phone.sync(server.remote);
    expect(pendingChanges(phone.progress)).toEqual({ events: [], rounds: [] });

    const fresh = answer(2, true);
    phone.play((p) => appendEvent(p, fresh));
    phone.play((p) => saveDailyRound(p, "flag", 2, won, 10));
    phone.play((p) => saveDailyRound(p, "hotcold", 2, { ...won, status: "playing" }, 10));
    const pending = pendingChanges(phone.progress);
    expect(pending.events.map((e) => e.id)).toEqual([fresh.id, dailyEventId("flag", 2)]);
    expect(pending.rounds).toEqual([{ mode: "flag", day: 2, round: won }]);
  });

  it("never sends a round whose day is not a valid index, so one bad save cannot block every sync", () => {
    const progress = saveDailyRound(emptyProgress(), "flag", 3, won, 10);
    progress.daily.flag["abc"] = won;
    progress.daily.flag["-1"] = won;
    expect(pendingChanges(startSync(progress, "u")).rounds.map((r) => r.day)).toEqual([3]);
  });

  it("is empty for progress no account has adopted", () => {
    expect(pendingChanges(withEvents(answer(1, true)))).toEqual({ events: [], rounds: [] });
  });
});

describe("a sync", () => {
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

    expect(phone.progress).toEqual(laptop.progress);
    expect(phone.progress.events).toHaveLength(4);
    expect(Object.keys(phone.progress.cards)).toHaveLength(3);
  });

  it("keeps one result when both devices finished the same daily", async () => {
    const server = fakeServer();
    const phone = device();
    const laptop = device();
    phone.play((p) => saveDailyRound(p, "flag", 9, won, 10));
    laptop.play((p) => saveDailyRound(p, "flag", 9, lost, 20));

    await phone.sync(server.remote);
    await laptop.sync(server.remote);

    for (const { progress } of [phone, laptop]) {
      expect(progress.daily.flag[9]).toEqual(won);
      expect(progress.events).toHaveLength(1);
      expect(progress.events[0]).toMatchObject({ id: dailyEventId("flag", 9), correct: true });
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
    expect(server.rows.size).toBe(1);
    expect(phone.progress.events).toHaveLength(1);
  });

  it("sends nothing when the server already has everything", async () => {
    const server = fakeServer();
    const phone = device();
    phone.play((p) => appendEvent(p, answer(1, true)));
    await phone.sync(server.remote);
    await phone.sync(server.remote);
    expect(server.pushes).toEqual([1]);
  });

  it("still receives when the server refuses what it is sent, which stays pending", async () => {
    const server = fakeServer();
    const [phone, laptop] = [device(), device()];
    laptop.play((p) => appendEvent(p, answer(1, true, "ARG", "laptop")));
    await laptop.sync(server.remote);

    server.limit(1);
    phone.play((p) => appendEvent(p, answer(1, true, "BRA", "phone")));
    await phone.sync(server.remote);
    expect(phone.ids()).toEqual(["laptop", "phone"]);
    expect(pendingChanges(phone.progress).events.map((e) => e.id)).toEqual(["phone"]);

    server.limit(Infinity);
    await phone.sync(server.remote);
    expect(pendingChanges(phone.progress).events).toEqual([]);
    expect(server.rows.size).toBe(2);
  });

  it("keeps what went up before the batch that was refused", async () => {
    const server = fakeServer();
    const phone = device();
    phone.play((p) => Array.from({ length: EVENT_BATCH + 1 }, (_, i) => answer(1, true, "BRA", `e${i}`)).reduce(appendEvent, p));
    server.limit(EVENT_BATCH);
    await phone.sync(server.remote);
    expect(pendingChanges(phone.progress).events).toHaveLength(1);
  });

  it("keeps an answer given while the sync was on the way", async () => {
    const server = fakeServer();
    const phone = device();
    phone.play((p) => appendEvent(p, answer(1, true, "BRA")));
    const result = (await syncOnce(phone.progress, server.remote))!;
    phone.play((p) => appendEvent(p, answer(1, true, "ARG")));
    phone.play((p) => applySync(p, result));

    expect(phone.progress.events.map((e) => e.countryId).sort()).toEqual(["ARG", "BRA"]);
    expect(pendingChanges(phone.progress).events.map((e) => e.countryId)).toEqual(["ARG"]);
    expect(isComplete(phone.progress, result)).toBe(true);
  });

  it("sends a long log in batches the server accepts", async () => {
    const server = fakeServer();
    const phone = device();
    const log = withEvents(...Array.from({ length: EVENT_BATCH + 20 }, (_, i) => answer(1, true, `C${i}`)));
    phone.play(() => startSync(log, "user-1"));
    await phone.sync(server.remote);
    expect(server.pushes).toEqual([EVENT_BATCH, 20]);
    expect(server.rows.size).toBe(EVENT_BATCH + 20);
  });
});

describe("reading only what is new", () => {
  it("does not read the whole copy again", async () => {
    const server = fakeServer();
    const phone = device();
    phone.play(() => startSync(withEvents(...Array.from({ length: 200 }, () => answer(1, true))), "user-1"));
    await phone.sync(server.remote);

    server.wait(OVERLAP * 2);
    phone.play((p) => appendEvent(p, answer(2, true)));
    phone.play((p) => saveDailyRound(p, "flag", 2, won, 10));
    // The first of these still carries the old cursor; from then on only the newest rows are in reach.
    await phone.sync(server.remote);
    await phone.sync(server.remote);
    expect(server.reads.at(-1)).toEqual({ since: expect.any(Number), rows: 3 });
    expect(server.reads.filter((r) => r.since === null)).toHaveLength(1);
  });

  it("does not read again what a device that only receives already got", async () => {
    const server = fakeServer();
    const laptop = device();
    await laptop.sync(server.remote);
    for (const day of [1, 2, 3]) {
      server.wait(OVERLAP * 2);
      server.begin().commit([answer(day, true)]);
      await laptop.sync(server.remote);
    }
    // Each read repeats the row the one before found in the overlap, and no older one.
    expect(server.reads.map((r) => r.rows)).toEqual([0, 1, 2, 2]);
  });

  it("changes nothing when there is nothing new, so nothing redraws", async () => {
    const server = fakeServer();
    const phone = device();
    phone.play((p) => appendEvent(p, answer(1, true)));
    await phone.sync(server.remote);
    for (let i = 0; i < 3; i++) {
      server.wait(OVERLAP);
      await phone.sync(server.remote);
    }
    const before = phone.progress;
    server.wait(OVERLAP);
    await phone.sync(server.remote);
    expect(phone.progress).toBe(before);
  });

  it("changes nothing either while the last rows still come in the overlap", async () => {
    const server = fakeServer();
    const phone = device();
    phone.play((p) => appendEvent(p, answer(1, true)));
    phone.play((p) => saveDailyRound(p, "flag", 1, won, 10));
    await phone.sync(server.remote);
    const before = phone.progress;
    for (let i = 0; i < 3; i++) {
      server.wait(OVERLAP / 10);
      await phone.sync(server.remote);
      expect(server.reads.at(-1)?.rows).toBe(3);
      expect(phone.progress).toBe(before);
    }
  });

  it("saves only what is pending, however long the log", async () => {
    const server = fakeServer();
    const phone = device();
    phone.play(() => startSync(withEvents(...Array.from({ length: 1000 }, () => answer(1, true))), "user-1"));
    await phone.sync(server.remote);
    expect(JSON.stringify(serializeProgress(phone.progress).sync).length).toBeLessThan(120);
  });

  // Stamped before a row already read, seen only after: a cursor at the newest row would skip it.
  it("gets a row committed out of order within the overlap, without reading everything", async () => {
    const server = fakeServer();
    const phone = device();
    const slow = server.begin();
    server.wait(OVERLAP - 1);
    server.begin().commit([answer(1, true, "ARG", "quick")]);
    await phone.sync(server.remote);
    expect(phone.ids()).toEqual(["quick"]);

    slow.commit([answer(1, true, "BRA", "slow")]);
    await phone.sync(server.remote);
    expect(phone.ids()).toEqual(["quick", "slow"]);
    expect(server.reads.filter((r) => r.since === null)).toHaveLength(1);
  });

  it("gets a row committed later than the overlap reaches, by reading everything again", async () => {
    const server = fakeServer();
    const phone = device();
    const stuck = server.begin();
    server.wait(OVERLAP * 5);
    server.begin().commit([answer(1, true, "ARG", "quick")]);
    await phone.sync(server.remote);
    stuck.commit([answer(1, true, "BRA", "stuck")]);
    await phone.sync(server.remote);
    expect(phone.ids()).toEqual(["quick", "stuck"]);
    expect(server.reads.at(-1)?.since).toBeNull();
  });

  // Many devices, writes that take any time to commit, reads in between: every row reaches every device.
  it("never loses a row, whatever the order writes commit in", async () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 40; round++) {
      const server = fakeServer();
      const phone = device();
      const laptop = device();
      const open: (() => void)[] = [];
      for (let step = 0; step < 60; step++) {
        server.wait(random(OVERLAP));
        const id = `r${round}s${step}`;
        const action = random(5);
        if (action === 0) {
          const slow = server.begin();
          open.push(() => slow.commit([answer(step, true, "BRA", id)]));
        } else if (action === 1 && open.length) open.splice(random(open.length), 1)[0]();
        else if (action === 2) phone.play((p) => appendEvent(p, answer(step, false, "JPN", id)));
        else await (action === 3 ? phone : laptop).sync(server.remote);
      }
      open.forEach((commit) => commit());
      await phone.sync(server.remote);
      await laptop.sync(server.remote);
      const stored = [...server.rows.keys()].sort();
      expect(phone.ids()).toEqual(stored);
      expect(laptop.ids()).toEqual(stored);
    }
  });

  it("sends again what a server restored from a backup lost", async () => {
    const server = fakeServer();
    const phone = device();
    phone.play((p) => appendEvent(p, answer(1, true, "BRA", "kept")));
    phone.play((p) => appendEvent(p, answer(1, true, "ARG", "lost")));
    await phone.sync(server.remote);
    server.rows.delete("lost");
    await phone.sync(server.remote);
    await phone.sync(server.remote);
    expect([...server.rows.keys()].sort()).toEqual(["kept", "lost"]);
  });

  it("does not read everything on every sync for a row it cannot use", async () => {
    const server = fakeServer();
    const phone = device();
    server.begin().commit([{ id: "bad", kind: "nope" } as unknown as ProgressEvent]);
    await phone.sync(server.remote);
    await phone.sync(server.remote);
    expect(server.reads.map((r) => r.since === null)).toEqual([true, false]);
  });

  it("reads again rows an older version of the game left out", async () => {
    const server = fakeServer();
    const phone = device();
    const row = answer(1, true, "BRA", "future");
    server.begin().commit([row]);
    server.wait(OVERLAP * 3);
    const pulled = await server.remote.pull(null);
    // The older version, to which the row makes no sense.
    const unread = { ...pulled, events: pulled.events.map((e) => ({ ...e, kind: "nope" }) as unknown as ProgressEvent) };
    phone.play((p) => applySync(p, { owner: "user-1", since: null, pulled: unread }));
    await phone.sync(server.remote);
    expect(phone.ids()).toEqual([]);

    phone.play(retrySkipped);
    await phone.sync(server.remote);
    expect(phone.ids()).toEqual(["future"]);
    expect(phone.progress.sync?.skipped).toBe(0);
    expect(retrySkipped(phone.progress)).toBe(phone.progress);
  });

  // The read began before the device forgot where it stood: its rows are only part of the copy.
  it("does not carry the cursor on from a read that no longer reaches back far enough", async () => {
    const server = fakeServer();
    server.begin().commit([answer(1, true, "BRA", "old")]);
    const phone = device();
    await phone.sync(server.remote);
    server.wait(OVERLAP * 3);
    server.begin().commit([answer(2, true, "ARG", "new")]);
    await phone.sync(server.remote);
    const late = (await syncOnce(phone.progress, server.remote))!;
    phone.play(() => startSync(emptyProgress(), "user-1"));
    phone.play((p) => applySync(p, late));
    expect(phone.progress.sync?.cursor).toBeNull();
  });

  it("does not carry it on either when another tab put an older save back", async () => {
    const server = fakeServer();
    server.begin().commit([answer(1, true)]);
    const phone = device();
    await phone.sync(server.remote);
    const older = phone.progress;
    for (const day of [2, 3]) {
      server.wait(OVERLAP * 3);
      server.begin().commit([answer(day, true)]);
      await phone.sync(server.remote);
    }
    const late = (await syncOnce(phone.progress, server.remote))!;
    phone.play(() => applySync(older, late));
    expect(phone.progress.sync?.cursor).toBe(older.sync?.cursor);
    await phone.sync(server.remote);
    expect(phone.progress.events).toHaveLength(3);
  });
});

describe("the sync state in a save", () => {
  it("survives saving and loading", async () => {
    const phone = device();
    phone.play((p) => appendEvent(p, answer(1, true)));
    await phone.sync(fakeServer().remote);
    phone.play((p) => saveDailyRound(p, "flag", 2, won, 10));
    expect(migrate(JSON.parse(JSON.stringify(serializeProgress(phone.progress))))).toEqual(phone.progress);
  });

  it("is dropped when malformed: the next sign-in sends everything again", () => {
    const saved = { ...serializeProgress(withEvents(answer(1, true))), sync: { owner: "u1", cursor: "x" } };
    expect(migrate(saved).sync).toBeUndefined();
  });
});

describe("startSync", () => {
  it("adopts the progress on this device for its first account", () => {
    const progress = saveDailyRound(withEvents(answer(1, true)), "flag", 1, won, 10);
    const pending = pendingChanges(startSync(progress, "u1"));
    expect(pending.events).toEqual(progress.events);
    expect(pending.rounds).toHaveLength(1);
  });

  it("goes on from where the same account left off, with what was played signed out", async () => {
    const phone = device("u1");
    phone.play((p) => appendEvent(p, answer(1, true)));
    await phone.sync(fakeServer().remote);
    expect(startSync(phone.progress, "u1")).toBe(phone.progress);
    phone.play((p) => appendEvent(p, answer(2, true, "ARG")));
    expect(pendingChanges(startSync(phone.progress, "u1")).events.map((e) => e.countryId)).toEqual(["ARG"]);
  });

  it("never hands one account's progress to another", async () => {
    const phone = device("u1");
    phone.play((p) => appendEvent(p, answer(1, true, "BRA")));
    phone.play((p) => saveDailyRound(p, "flag", 1, won, 10));
    await phone.sync(fakeServer().remote);
    phone.play((p) => appendEvent(p, answer(2, true, "ARG")));
    phone.play((p) => saveDailyRound(p, "flag", 2, { ...lost, target: "ARG" }, 10));

    const next = startSync(phone.progress, "u2");
    expect(next.sync).toMatchObject({ owner: "u2", cursor: null });
    expect(next.events.map((e) => e.countryId)).toEqual(["ARG", "ARG"]);
    expect(Object.keys(next.cards)).toEqual([cardKey("ARG", "flag")]);
    expect(Object.keys(next.daily.flag)).toEqual(["2"]);
  });

  it("leaves a round in progress with the account that began it", () => {
    const playing: Round = { target: "", guesses: ["ARG"], status: "playing", hints: 1 };
    const phone = device("u1");
    phone.play((p) => saveDailyRound(p, "flag", 2, playing, 10));
    phone.play((p) => saveDailyRound(p, "hotcold", 2, playing, 10));

    expect(startSync(phone.progress, "u1").daily.flag[2]).toEqual(playing);
    expect(startSync(phone.progress, "u2").daily).toEqual({ hotcold: {}, flag: {} });
  });

  it("brings a round begun signed out into the first account", () => {
    const playing: Round = { target: "", guesses: ["ARG"], status: "playing", hints: 0 };
    const progress = saveDailyRound(emptyProgress(), "flag", 2, playing, 10);
    expect(startSync(progress, "u1").daily.flag[2]).toEqual(playing);
  });

  it("keeps all of an erased account's progress for the next one", async () => {
    const phone = device("u1");
    phone.play((p) => appendEvent(p, answer(1, true)));
    await phone.sync(fakeServer().remote);
    const next = startSync(forgetAccount(phone.progress), "u2");
    expect(pendingChanges(next).events).toHaveLength(1);
  });

  it("does not take a sync that was on the way for the account before", async () => {
    const phone = device("u1");
    phone.play((p) => appendEvent(p, answer(1, true)));
    const late = (await syncOnce(phone.progress, fakeServer().remote))!;
    const next = startSync(forgetAccount(phone.progress), "u2");
    expect(applySync(next, late)).toBe(next);
  });
});
