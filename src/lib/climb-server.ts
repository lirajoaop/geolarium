import { answersToSend, adoptServerDay, isOtherClimb, isTakenDay, type ServerClimb } from "@/engine/path-sync";
import { closePathDay } from "@/engine/path-days";
import { PROMPTS_PER_ROUND } from "@/engine/prompts";
import { currentAccount, isSignedIn, subscribeAccount, watchAccount } from "./account";
import { DailyApiError, dailyApi, isOver, SERVER_DAILY } from "./daily-api";
import { readPathDays, subscribePathDays, updatePathDays } from "./path-store";
import { readUntilDone } from "./read-retry";
import { currentDay, subscribeDay } from "./today";

/**
 * Keeps the climbs of a signed-in player in step with the daily server, for
 * every page and one request at a time for each day: it reads the climb the
 * server holds, brings it in, and sends the answers given here that it lacks.
 * The game never waits for it, nor hears of a failure. It needs only what is
 * saved, not the questions.
 */

type Sender = {
  /** The climb as the server last told it; null when it is to be read again. */
  server: ServerClimb | null;
  /** A request is on its way. */
  asking: boolean;
  /** The last try failed, and `stop` cancels the next one. */
  waiting: boolean;
  /** How many answers the climb had here at the last try. */
  tried: number;
  /** Nothing more to ask until the site is opened again, or the account changes. */
  over: boolean;
  /** The climb the server holds, when this version of the game can't play it. */
  unplayable: ServerClimb | null;
  stop: () => void;
};

/** Hears the climb the server holds. False when this version of the game can't play it. */
type Hear = (server: ServerClimb) => boolean;

/** Of the days asked about in this sign-in. */
const senders = new Map<number, Sender>();
const listeners = new Map<number, Set<Hear>>();

function senderOf(day: number): Sender {
  let sender = senders.get(day);
  if (!sender) senders.set(day, (sender = { server: null, asking: false, waiting: false, tried: 0, over: false, unplayable: null, stop: () => {} }));
  return sender;
}

const climbHere = (day: number) => readPathDays().days[day];

/** Whether there is something to ask or to tell the server about a day. */
function owes(day: number, { over, server }: Sender): boolean {
  if (over || !isSignedIn() || !isTakenDay(day, currentDay())) return false;
  const climb = climbHere(day);
  if (climb?.synced || climb?.closed) return false;
  return server ? answersToSend(climb, server) !== null : climb !== undefined || Boolean(listeners.get(day)?.size);
}

/** The server holds another climb than the one this device went by. */
const isConflict = (error: unknown) => error instanceof DailyApiError && (error.code === "answered" || error.code === "repeated");

/** A failure that may pass. The server refuses today too, while its clock is behind this device's. */
const mayPass = (error: unknown) =>
  !(error instanceof DailyApiError) || ["offline", "internal", "rate_limited", "closed"].includes(error.code);

function takeIn(day: number, sender: Sender, server: ServerClimb) {
  sender.server = server;
  const hearing = [...(listeners.get(day) ?? [])];
  if (!hearing.every((hear) => hear(server))) {
    Object.assign(sender, { over: true, unplayable: server });
    return;
  }
  const today = currentDay();
  // Only the page of the climb can tell whether this version plays it, so of today another one waits for that page.
  if (!hearing.length && day === today && isOtherClimb(climbHere(day), server)) return;
  updatePathDays((days) => adoptServerDay(days, day, server, today));
}

async function settle(day: number, sender: Sender) {
  let conflicts = 0;
  while (owes(day, sender)) {
    const climb = climbHere(day);
    const answers = sender.server && answersToSend(climb, sender.server);
    try {
      const reply = await (answers
        ? dailyApi.answerClimb({ day, prompts: climb.prompts, answers, unranked: climb.signedOut === true })
        : dailyApi.climb(day));
      takeIn(day, sender, reply);
    } catch (error) {
      // Another device got there first, which it can do once for each question.
      if (!isConflict(error) || ++conflicts > PROMPTS_PER_ROUND) throw error;
      sender.server = null;
    }
  }
}

async function attempt(day: number, sender: Sender) {
  const accountChanged = watchAccount();
  Object.assign(sender, { asking: true, waiting: false, tried: climbHere(day)?.answers.length ?? 0 });
  try {
    await settle(day, sender);
  } catch (error) {
    // What was refused to one account says nothing of the next one's climb.
    if (sender.over || accountChanged()) return;
    if (isOver(error, day, currentDay())) updatePathDays((days) => closePathDay(days, day));
    else if (mayPass(error)) {
      sender.waiting = owes(day, sender);
      if (sender.waiting) throw error;
      return;
    }
    sender.over = true;
  } finally {
    sender.asking = false;
  }
}

/** Asks the server about a day if there is anything to. A try waiting its turn goes ahead for a new answer, or if `now`. */
function check(day: number, now = false) {
  const sender = senderOf(day);
  if (sender.asking || !owes(day, sender)) return;
  if (sender.waiting && !now && climbHere(day)?.answers.length === sender.tried) return;
  sender.stop();
  sender.stop = readUntilDone(() => attempt(day, sender));
}

function checkAll() {
  const today = currentDay();
  check(today - 1);
  check(today);
}

/** The sign-in the senders work for. */
let signIn: number | null = null;

function followAccount() {
  const account = currentAccount();
  const now = account.status === "signed-in" ? account.signIn : null;
  if (now === signIn) return;
  signIn = now;
  for (const sender of senders.values()) {
    sender.over = true;
    sender.stop();
  }
  senders.clear();
  checkAll();
}

let started = false;

/** Called by every page, after the account is resumed: sends what an earlier page left unsent, and what is answered from now on. */
export function resumeClimbs() {
  if (!SERVER_DAILY || started) return;
  started = true;
  subscribeAccount(followAccount);
  subscribePathDays(checkAll);
  subscribeDay(checkAll);
  followAccount();
}

/** Asks for the climb of a day now, and calls `hear` with each one the server tells before it is brought in. Returns what stops it. */
export function hearClimb(day: number, hear: Hear): () => void {
  const hearing = listeners.get(day) ?? new Set();
  listeners.set(day, hearing.add(hear));
  const { unplayable } = Object.assign(senderOf(day), { server: null });
  // Not asked again, but told to each page that opens.
  if (unplayable) hear(unplayable);
  check(day, true);
  return () => {
    hearing.delete(hear);
    const sender = senderOf(day);
    if (sender.asking || owes(day, sender)) return;
    sender.stop();
    sender.waiting = false;
  };
}
