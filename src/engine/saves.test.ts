import { describe, expect, it } from "vitest";
import { deriveCards, type AnswerEvent } from "./events";
import { appendEvent, emptyProgress, saveDailyRound, type Progress } from "./progress";
import type { Round } from "./round";
import { keepUnsaved } from "./saves";
import { applySync, pendingChanges, startSync } from "./sync";

const answer = (id: string, day = 1): AnswerEvent => ({
  kind: "answer",
  id,
  at: day,
  day,
  countryId: "BRA",
  facet: "flag",
  origin: "practice",
  correct: true,
});

const playing = (...guesses: string[]): Round => ({ target: "BRA", guesses, status: "playing", hints: 0 });
const won: Round = { target: "BRA", guesses: ["ARG", "BRA"], status: "won", hints: 0 };
const lost: Round = { target: "BRA", guesses: ["ARG"], status: "lost", hints: 0 };
const withRound = (round: Round, base = emptyProgress()): Progress => saveDailyRound(base, "flag", 5, round, 1);

describe("keepUnsaved", () => {
  it("returns the save itself when it lacks nothing, so nothing is written or redrawn", () => {
    const mine = appendEvent(emptyProgress(), answer("a"));
    const saved = appendEvent(structuredClone(mine), answer("b"));
    expect(keepUnsaved(saved, mine)).toBe(saved);
  });

  it("joins both logs and replays the cards", () => {
    const merged = keepUnsaved(
      appendEvent(emptyProgress(), answer("late", 9)),
      appendEvent(emptyProgress(), answer("early")),
    );
    expect(merged.events.map((e) => e.id)).toEqual(["early", "late"]);
    expect(merged.cards).toEqual(deriveCards(merged.events));
  });

  it.each([
    ["the one with more guesses", playing("ARG"), playing("ARG", "CHL"), "mine"],
    ["the one with more hints", playing("ARG"), { ...playing("ARG"), hints: 1 }, "mine"],
    ["the finished one", playing("ARG", "CHL", "PER"), won, "mine"],
    ["the saved one when it finished", lost, won, "saved"],
    ["the saved one when neither is ahead", playing("CHL"), playing("ARG"), "saved"],
  ])("keeps, of a day's two rounds, %s", (_, saved, mine, kept) => {
    const merged = keepUnsaved(withRound(saved), withRound(mine));
    expect(merged.daily.flag[5]).toEqual(kept === "mine" ? mine : saved);
  });

  it("keeps what each tab still had to send, and nothing the server already has", () => {
    const start = startSync(appendEvent(emptyProgress(), answer("old")), "ana");
    const synced = applySync(start, {
      owner: "ana",
      since: null,
      pulled: { events: [answer("old"), answer("elsewhere")], rounds: [], cursor: 100, total: 2 },
    });
    const merged = keepUnsaved(appendEvent(start, answer("b")), appendEvent(withRound(won, synced), answer("a")));
    const pending = pendingChanges(merged);
    expect(pending.events.map((e) => e.id).sort()).toEqual(["a", "b", "daily:flag:5", "old"]);
    expect(pending.rounds.map((r) => r.day)).toEqual([5]);
    // The save had read nothing yet, so the next sync reads it all.
    expect(merged.sync?.cursor).toBeNull();
  });

  it("lists a round to send once, even if the save already listed it", () => {
    const mine = withRound(won, startSync(emptyProgress(), "ana"));
    const saved: Progress = { ...mine, daily: { ...mine.daily, flag: { 5: playing("ARG") } } };
    expect(keepUnsaved(saved, mine).sync?.rounds).toEqual(["flag:5"]);
  });

  it("takes the save of another account as it is", () => {
    const mine = startSync(appendEvent(emptyProgress(), answer("a")), "ana");
    const saved = startSync(emptyProgress(), "bia");
    expect(keepUnsaved(saved, mine)).toBe(saved);
  });
});
