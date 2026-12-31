import { answersToSend, type ServerClimb } from "@/engine/path-sync";
import { isSignedIn, watchAccount } from "./account";
import { DailyApiError, dailyApi, isOver } from "./daily-api";
import { readPathDays, subscribePathDays } from "./path-store";
import { readUntilDone } from "./read-retry";
import { currentDay } from "./today";

/** The server holds another climb, or other questions, than the ones this device went by. */
const isConflict = (error: unknown) =>
  error instanceof DailyApiError && (error.code === "answered" || error.code === "repeated" || error.code === "other_questions");

/** Asking again would bring the same: the day is over, or the service does not take what this page sends. */
const isFinal = (error: unknown, day: number) =>
  isOver(error, day, currentDay()) || (error instanceof DailyApiError && error.code === "bad_request");

/**
 * Keeps the climb of a day in step with the daily server, for a signed-in
 * player: reads the one it holds, then sends each answer given here, in order.
 * The game never waits for it, nor hears of a failure: it tries again later.
 * `adopt` brings a climb of the server into the game, false when this page
 * can't play it. Returns what stops it, once the answers given are sent.
 */
export function followClimb(day: number, adopt: (server: ServerClimb) => boolean): () => void {
  /** The climb as the server last told it; null when that may have changed without this device hearing. */
  let server: ServerClimb | null = null;
  let settling = false;
  let over = false;
  let stopTrying = () => {};
  const accountChanged = watchAccount();

  /** False when the server is known to have every answer given here. */
  const mayOwe = () => {
    const climb = readPathDays().days[day];
    return climb !== undefined && (!server || answersToSend(climb, server) !== null);
  };

  async function settle() {
    let conflicted = false;
    while (isSignedIn()) {
      server ??= await dailyApi.climb(day);
      if (accountChanged()) return;
      if (!adopt(server)) {
        over = true;
        return;
      }
      const climb = readPathDays().days[day];
      const answers = answersToSend(climb, server);
      if (!answers) return;
      try {
        server = await dailyApi.answerClimb({ day, prompts: climb.prompts, answers, unranked: climb.signedOut === true });
      } catch (error) {
        server = null;
        // Another device got there first: its climb is read and brought in at once.
        if (conflicted || !isConflict(error)) throw error;
        conflicted = true;
      }
    }
  }

  async function attempt() {
    settling = true;
    try {
      await settle();
    } catch (error) {
      if (!isFinal(error, day)) throw error;
      over = true;
    } finally {
      settling = false;
    }
  }

  function start() {
    stopTrying();
    stopTrying = readUntilDone(attempt);
  }

  const unsubscribe = subscribePathDays(() => {
    if (!settling && !over && mayOwe()) start();
  });
  start();
  return () => {
    unsubscribe();
    // The player may leave right after the last answer, which still counts in the ranking.
    if (over || !mayOwe()) stopTrying();
  };
}
