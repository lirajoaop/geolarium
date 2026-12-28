import { describe, expect, it } from "vitest";
import { dailyCountryId } from "./daily";
import { revealOrder } from "./flag";
import {
  claimFreeSession,
  dailyTargets,
  FREE_RECENT,
  nextFreeRound,
  parseFreeSession,
  pickFreeTarget,
  saveFreeRound,
  updateFreeRound,
  type FreeSession,
} from "./free-play";
import { addGuess, giveUp } from "./round";
import { cardKey, emptyProgress, modeStats, currentStreak, type Progress } from "./progress";
import { createRng } from "./random";
import { stamp } from "./test-stamp";

const IDS = Array.from({ length: 60 }, (_, i) => `C${String(i).padStart(2, "0")}`);
const TODAY = 340;
const SPOILERS = dailyTargets(IDS, TODAY);
const fixed = (value: number) => () => value;

function play(session: FreeSession, guesses: string[]): FreeSession {
  return guesses.reduce((s, id) => {
    const result = addGuess(s.round, id);
    return "round" in result ? updateFreeRound(s, result.round) : s;
  }, session);
}

describe("pickFreeTarget", () => {
  it("never draws today's daily country of any mode", () => {
    const daily = dailyTargets(IDS, TODAY);
    expect(daily).toEqual(new Set([dailyCountryId(IDS, "hotcold", TODAY), dailyCountryId(IDS, "flag", TODAY)]));
    const rng = createRng(7);
    for (let i = 0; i < 500; i++) expect(daily.has(pickFreeTarget(IDS, SPOILERS, [], rng))).toBe(false);
  });

  it("keeps recent countries out while others are left", () => {
    const recent = IDS.slice(0, 50);
    const rng = createRng(3);
    for (let i = 0; i < 200; i++) expect(recent).not.toContain(pickFreeTarget(IDS, SPOILERS, recent, rng));
  });

  it("lets recent countries back once nothing else is left, but still not the daily ones", () => {
    const daily = dailyTargets(IDS, TODAY);
    const pick = pickFreeTarget(IDS, SPOILERS, IDS, fixed(0.999));
    expect(IDS).toContain(pick);
    expect(daily.has(pick)).toBe(false);
  });

  it("spreads its draws over the whole list", () => {
    const rng = createRng(11);
    const seen = new Set(Array.from({ length: 2000 }, () => pickFreeTarget(IDS, SPOILERS, [], rng)));
    expect(seen.size).toBe(IDS.length - dailyTargets(IDS, TODAY).size);
  });
});

describe("nextFreeRound", () => {
  it("starts a fresh round on a random country and remembers it", () => {
    const s = nextFreeRound(null, "flag", IDS, SPOILERS, createRng(1));
    expect(s.mode).toBe("flag");
    expect(s.round).toEqual({ target: s.round.target, guesses: [], status: "playing", hints: 0 });
    expect(s.recent).toEqual([s.round.target]);
    expect({ played: s.played, won: s.won }).toEqual({ played: 0, won: 0 });
  });

  it("goes on without end and without repeats inside the recent window", () => {
    const rng = createRng(5);
    let s = nextFreeRound(null, "hotcold", IDS, SPOILERS, rng);
    const targets = [s.round.target];
    for (let i = 0; i < 100; i++) {
      s = nextFreeRound(s, i % 2 ? "flag" : "hotcold", IDS, SPOILERS, rng);
      targets.push(s.round.target);
    }
    expect(s.recent).toHaveLength(FREE_RECENT);
    for (let i = 0; i + FREE_RECENT <= targets.length; i++) {
      expect(new Set(targets.slice(i, i + FREE_RECENT)).size).toBe(FREE_RECENT);
    }
  });

  it("gives each round its own order of flag tiles", () => {
    const rng = createRng(9);
    const orders = new Set<string>();
    let s: FreeSession | null = null;
    for (let i = 0; i < 20; i++) {
      s = nextFreeRound(s, "flag", IDS, SPOILERS, rng);
      orders.add(revealOrder(`free:${s.seed}`).join());
    }
    expect(orders.size).toBeGreaterThan(1);
  });
});

describe("updateFreeRound", () => {
  it("counts a round in the tally once, when it ends", () => {
    let s = nextFreeRound(null, "hotcold", IDS, SPOILERS, createRng(2));
    const other = IDS.find((id) => id !== s.round.target)!;
    s = play(s, [other]);
    expect({ played: s.played, won: s.won }).toEqual({ played: 0, won: 0 });
    s = play(s, [s.round.target]);
    expect({ played: s.played, won: s.won }).toEqual({ played: 1, won: 1 });
    s = updateFreeRound(s, s.round);
    expect(s.played).toBe(1);

    s = nextFreeRound(s, "flag", IDS, SPOILERS, createRng(4));
    s = updateFreeRound(s, giveUp(s.round));
    expect({ played: s.played, won: s.won }).toEqual({ played: 2, won: 1 });
  });

  it("drops an unfinished round from the tally when the next one starts", () => {
    let s = nextFreeRound(null, "hotcold", IDS, SPOILERS, createRng(2));
    s = play(s, [IDS.find((id) => id !== s.round.target)!]);
    s = nextFreeRound(s, "hotcold", IDS, SPOILERS, createRng(8));
    expect(s.played).toBe(0);
  });
});

describe("saveFreeRound", () => {
  const won = { target: "C10", guesses: ["C01", "C10"], status: "won" as const, hints: 0 };

  it("reviews the mode's facet like a daily round does", () => {
    let p = saveFreeRound(emptyProgress(), "flag", won, TODAY, stamp());
    expect(p.cards[cardKey("C10", "flag")]).toEqual({ box: 2, due: TODAY + 2 });
    p = saveFreeRound(p, "hotcold", { ...won, status: "lost" }, TODAY, stamp());
    expect(p.cards[cardKey("C10", "location")]).toEqual({ box: 1, due: TODAY + 1 });
  });

  it("sends a win in overtime back to box 1", () => {
    const start: Progress = { ...emptyProgress(), cards: { [cardKey("C10", "flag")]: { box: 3, due: 0 } } };
    const overtime = { ...won, guesses: [...IDS.slice(0, 6), "C10"] };
    expect(saveFreeRound(start, "flag", overtime, TODAY, stamp()).cards[cardKey("C10", "flag")]).toEqual({ box: 1, due: TODAY + 1 });
  });

  it("stays out of the daily rounds, so streaks and stats ignore it", () => {
    const p = saveFreeRound(emptyProgress(), "hotcold", won, TODAY, stamp());
    expect(p.daily).toEqual(emptyProgress().daily);
    expect(modeStats(p, "hotcold")).toEqual({ played: 0, won: 0 });
    expect(currentStreak(p, ["hotcold", "flag"], TODAY)).toBe(0);
  });

  it("leaves the cards alone while the round is in play", () => {
    const p = emptyProgress();
    expect(saveFreeRound(p, "flag", { ...won, guesses: ["C01"], status: "playing" }, TODAY, stamp())).toBe(p);
  });
});

describe("claimFreeSession", () => {
  const begun = play(nextFreeRound(null, "flag", IDS, SPOILERS, createRng(6)), ["C00", "C01"]);
  const claim = (s: FreeSession, owner?: string) => claimFreeSession(s, owner, IDS, SPOILERS, createRng(9));

  it("joins the first account when begun signed out", () => {
    expect(claim(begun)).toBe(begun);
    expect(claim(begun, "ana")).toEqual({ ...begun, owner: "ana" });
  });

  it("goes on for the same account, round after round", () => {
    const next = nextFreeRound(claim(begun, "ana"), "hotcold", IDS, SPOILERS, createRng(3));
    expect(next.owner).toBe("ana");
    expect(claim(next, "ana")).toBe(next);
  });

  it("starts over for another account, in the same mode", () => {
    const ended = updateFreeRound(claim(begun, "ana"), giveUp(begun.round));
    expect(claim(ended, "bia")).toMatchObject({
      mode: "flag",
      owner: "bia",
      played: 0,
      won: 0,
      round: { guesses: [], status: "playing", hints: 0 },
    });
  });
});

describe("parseFreeSession", () => {
  it("reads back a saved session", () => {
    const s = play(nextFreeRound(null, "flag", IDS, SPOILERS, createRng(6)), ["C00", "C01"]);
    expect(parseFreeSession(JSON.parse(JSON.stringify(s)), IDS, SPOILERS)).toEqual(s);
    const owned = { ...s, owner: "ana" };
    expect(parseFreeSession(JSON.parse(JSON.stringify(owned)), IDS, SPOILERS)).toEqual(owned);
  });

  it("refuses anything malformed or with an unknown country", () => {
    const s = nextFreeRound(null, "hotcold", IDS, SPOILERS, createRng(6));
    expect(parseFreeSession(null, IDS, SPOILERS)).toBeNull();
    expect(parseFreeSession({ ...s, mode: "shape" }, IDS, SPOILERS)).toBeNull();
    expect(parseFreeSession({ ...s, round: { ...s.round, target: "XXX" } }, IDS, SPOILERS)).toBeNull();
    expect(parseFreeSession({ ...s, played: -1 }, IDS, SPOILERS)).toBeNull();
    expect(parseFreeSession({ ...s, recent: [1] }, IDS, SPOILERS)).toBeNull();
    expect(parseFreeSession({ ...s, owner: 1 }, IDS, SPOILERS)).toBeNull();
  });

  it("drops a round whose country has become today's daily challenge", () => {
    const s = nextFreeRound(null, "hotcold", IDS, SPOILERS, createRng(6));
    const daily = dailyCountryId(IDS, "flag", TODAY + 1);
    expect(parseFreeSession({ ...s, round: { ...s.round, target: daily } }, IDS, dailyTargets(IDS, TODAY + 1))).toBeNull();
  });
});
