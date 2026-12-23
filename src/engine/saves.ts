import { deriveCards, mergeEvents } from "./events";
import { roundKey, type Progress } from "./progress";
import type { Round } from "./round";
import type { DailyMode } from "./types";

/** True when `mine` went further than the same day's round in the save. */
function isAhead(mine: Round, saved: Round | undefined): boolean {
  if (!saved) return true;
  if (saved.status !== "playing") return false;
  if (mine.status !== "playing") return true;
  if (mine.guesses.length !== saved.guesses.length) return mine.guesses.length > saved.guesses.length;
  return mine.hints > saved.hints;
}

/**
 * The save another tab wrote, plus whatever this tab holds that it lacks. Two
 * tabs that save at the same moment each write over the other's change; both
 * then run this and end up with the same progress. Returns `saved` itself when
 * it lacks nothing. A save of another account is taken as it is, so one
 * account's progress never joins another's.
 */
export function keepUnsaved(saved: Progress, mine: Progress): Progress {
  if (saved.sync?.owner !== mine.sync?.owner) return saved;
  const ids = new Set(saved.events.map((e) => e.id));
  const events = mine.events.filter((e) => !ids.has(e.id));
  const rounds = (Object.keys(mine.daily) as DailyMode[]).flatMap((mode) =>
    Object.entries(mine.daily[mode])
      .filter(([day, round]) => isAhead(round, saved.daily[mode][day]))
      .map(([day, round]) => ({ mode, day, round })),
  );
  if (!events.length && !rounds.length) return saved;

  const daily = { hotcold: { ...saved.daily.hotcold }, flag: { ...saved.daily.flag } };
  for (const { mode, day, round } of rounds) daily[mode][day] = round;
  const merged: Progress = { ...saved, daily };
  if (events.length) {
    merged.events = mergeEvents(saved.events, events);
    merged.cards = deriveCards(merged.events);
  }
  if (saved.sync && mine.sync) {
    // Each row brought back is pending if it was here. The cursor stays the save's: all it covers is in the save.
    const pendingEvents = new Set(mine.sync.events);
    const pendingRounds = new Set(mine.sync.rounds);
    const keys = rounds.map(({ mode, day }) => roundKey(mode, Number(day)));
    merged.sync = {
      ...saved.sync,
      events: [...saved.sync.events, ...events.map((e) => e.id).filter((id) => pendingEvents.has(id))],
      // A round the save took back into play may still be listed there.
      rounds: [...new Set([...saved.sync.rounds, ...keys.filter((key) => pendingRounds.has(key))])],
    };
  }
  return merged;
}
