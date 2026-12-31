import { describe, expect, it } from "vitest";
import { claimPathDays, closePathDay, NO_DAYS, type PathDay, type PathDays } from "./path-days";
import { adoptServerDay, answersToSend, hasEveryClimb, isTakenDay, markSynced, mergeClimbs, pendingClimbs, type RemoteClimb, type ServerClimb } from "./path-sync";
import type { Band } from "./prompts";

const PROMPTS = ["q1", "q2", "q3", "q4", "q5"];
const OTHERS = ["q1", "q2", "q3", "q4", "q9"];
const ALL = ["ARG", "FRA", "JPN", "EGY", "USA"];
const BANDS: (Band | null)[] = [5, 4, null, 2, 1];

const local = (n: number, more: Partial<PathDay> = {}): PathDay => ({ prompts: PROMPTS, answers: ALL.slice(0, n), bands: BANDS.slice(0, n), flown: n, ...more });
const server = (n: number, more: Partial<ServerClimb> = {}): ServerClimb => ({ prompts: PROMPTS, answers: ALL.slice(0, n), bands: BANDS.slice(0, n), unranked: false, ...more });
const holding = (day: PathDay): PathDays => ({ version: 1, days: { 7: day }, owner: "ana" });

describe("adopting the server's climb", () => {
  it("changes nothing for a climb the server has not heard of", () => {
    for (const saved of [NO_DAYS, holding(local(2))]) {
      expect(adoptServerDay(saved, 7, server(0))).toBe(saved);
      expect(adoptServerDay(saved, 7, server(0, { prompts: OTHERS }))).toBe(saved);
    }
  });

  it("picks up what another device answered, with nothing left to fly", () => {
    expect(adoptServerDay(NO_DAYS, 7, server(3)).days[7]).toEqual(local(3));
    expect(adoptServerDay(holding(local(1)), 7, server(3)).days[7]).toEqual(local(3));
  });

  it("goes on with a climb the server is behind of, or level with", () => {
    const flying = holding(local(3, { flown: 2 }));
    for (const n of [1, 2, 3]) expect(adoptServerDay(flying, 7, server(n))).toBe(flying);
  });

  it("takes the server's bands, frozen with the questions of the day", () => {
    const next = adoptServerDay(holding(local(3, { flown: 2, signedOut: true })), 7, server(2, { bands: [5, 3] }));
    expect(next.days[7]).toEqual(local(3, { flown: 2, signedOut: true, bands: [5, 3, null] }));
  });

  it("gives way to the server when another device answered first", () => {
    const theirs = server(2, { answers: ["ARG", "DEU"], bands: [5, 1] });
    const next = adoptServerDay(holding(local(3)), 7, theirs);
    expect(next.days[7]).toEqual({ prompts: PROMPTS, answers: ["ARG", "DEU"], bands: [5, 1], flown: 2 });
    expect(adoptServerDay(holding(local(2)), 7, server(1, { prompts: OTHERS })).days[7]).toEqual(local(1, { prompts: OTHERS }));
  });

  it("gives way even with the climb finished here, whether or not the server's is", () => {
    const theirs = ["DEU", "BRA", "CHN", "LBY", "CAN"];
    for (const n of [2, 5]) {
      expect(adoptServerDay(holding(local(5)), 7, server(n, { answers: theirs.slice(0, n) })).days[7].answers).toEqual(theirs.slice(0, n));
    }
  });

  it("keeps the climb finished here over one left halfway on a day gone by, for the history", () => {
    const halfway = server(4, { answers: ["ARG", "FRA", "JPN", "CHN"] });
    const kept = adoptServerDay(holding(local(5)), 7, halfway, 8);
    expect(kept.days[7]).toEqual(local(5, { closed: true }));
    expect(pendingClimbs(kept, 8)).toHaveLength(1);
    expect(adoptServerDay(holding(local(3)), 7, halfway, 8).days[7].answers).toEqual(halfway.answers);
    const whole = server(5, { answers: ["DEU", "BRA", "CHN", "LBY", "CAN"] });
    expect(adoptServerDay(holding(local(5)), 7, whole, 8).days[7].answers).toEqual(whole.answers);
  });
});

describe("the answers to send", () => {
  it("go one at a time from what the server knows, if anything", () => {
    expect(answersToSend(local(4), server(0))).toEqual(ALL.slice(0, 1));
    expect(answersToSend(local(1), server(0))).toEqual(ALL.slice(0, 1));
    expect(answersToSend(local(2), server(1))).toEqual(ALL.slice(0, 2));
    expect(answersToSend(local(5), server(2))).toEqual(ALL.slice(0, 3));
  });

  it("are none when the server has them, or holds another climb", () => {
    expect(answersToSend(undefined, server(0))).toBeNull();
    for (const n of [2, 3]) expect(answersToSend(local(2), server(n))).toBeNull();
    expect(answersToSend(local(3), server(0, { prompts: OTHERS }))).toBeNull();
    expect(answersToSend(local(3), server(2, { answers: ["ARG", "DEU"] }))).toBeNull();
  });
});

describe("the climbs of the account's history", () => {
  const remote = (day: number, more: Partial<RemoteClimb["round"]> = {}): RemoteClimb => ({ day, round: { prompts: PROMPTS, answers: ALL, bands: BANDS, ...more } });
  const days = (entries: Record<number, PathDay>): PathDays => ({ version: 1, days: entries, owner: "ana" });

  it("lacks only the finished climbs it was not sent", () => {
    const saved = days({ 7: local(5), 8: local(5, { synced: true }), 9: local(4) });
    expect(pendingClimbs(saved, null)).toEqual([remote(7)]);
    expect(pendingClimbs(markSynced(saved, [remote(7)]), null)).toEqual([]);
    expect(markSynced(saved, [])).toBe(saved);
  });

  it("wait for their day to be closed to the daily server, which writes the others itself", () => {
    const saved = days({ 7: local(5), 8: local(5) });
    expect(pendingClimbs(saved, 8)).toEqual([]);
    expect(pendingClimbs(saved, 9)).toEqual([remote(7)]);
    expect(pendingClimbs(closePathDay(saved, 8), 8)).toEqual([remote(8)]);
    expect([5, 6, 7, 8, 9].filter((day) => isTakenDay(day, 8))).toEqual([7, 8]);
  });

  it("come to a new device, and settle what each one lacks", () => {
    const first = mergeClimbs(NO_DAYS, { rounds: [remote(7), remote(8)], total: 2 }, true);
    expect(first).toEqual({ version: 1, days: { 7: local(5, { synced: true }), 8: local(5, { synced: true }) } });
    expect(hasEveryClimb(first, 2)).toBe(true);
    // Another device finished one that this read did not bring.
    expect(hasEveryClimb(first, 3)).toBe(false);
    expect(mergeClimbs(first, { rounds: [remote(8)], total: 2 }, false)).toBe(first);
  });

  it("come back to a player after another one used the device", () => {
    const mine = days({ 7: local(5, { synced: true }) });
    const back = claimPathDays(claimPathDays(mine, "bia"), "ana");
    expect(back.days).toEqual({});
    expect(hasEveryClimb(back, 1)).toBe(false);
    expect(mergeClimbs(back, { rounds: [remote(7)], total: 1 }, true)).toEqual(mine);
  });

  it("win over this device's, but do not land a balloon still in the air", () => {
    const saved = days({ 7: local(5, { flown: 4 }), 8: local(3), 9: local(5) });
    const merged = mergeClimbs(saved, { rounds: [remote(7), remote(8), remote(9, { bands: [1, 1, 1, 1, 1] })], total: 3 }, false);
    expect(merged.days[7]).toEqual(local(5, { flown: 4, synced: true }));
    expect(merged.days[8]).toEqual(local(5, { synced: true }));
    expect(merged.days[9]).toEqual(local(5, { bands: [1, 1, 1, 1, 1], synced: true }));
  });

  it("are pending again when a whole read finds they are gone", () => {
    const saved = days({ 7: local(5, { synced: true }), 8: local(5, { synced: true }) });
    const merged = mergeClimbs(saved, { rounds: [remote(8)], total: 1 }, true);
    expect(pendingClimbs(merged, null).map(({ day }) => day)).toEqual([7]);
    expect(hasEveryClimb(merged, 1)).toBe(true);
  });

  it("are counted when this version can't read them, so as not to ask forever", () => {
    const strange = [null, { day: -1, round: remote(1).round }, { day: 3 }, remote(4, { answers: ALL.slice(0, 4) }), remote(5, { bands: [9, 1, 1, 1, 1] as unknown as Band[] })];
    const merged = mergeClimbs(NO_DAYS, { rounds: [...strange, remote(7)] as RemoteClimb[], total: 6 }, true);
    expect(Object.keys(merged.days)).toEqual(["7"]);
    expect(merged.skipped).toBe(5);
    expect(hasEveryClimb(merged, 6)).toBe(true);
    // Everything understood later, the count goes back to nothing.
    expect(mergeClimbs(merged, { rounds: [remote(7)], total: 1 }, true).skipped).toBe(0);
  });
});
