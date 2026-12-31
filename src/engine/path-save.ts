import { answerPrompt, newPathRound, PROMPTS_PER_ROUND, RECENT_PROMPTS, withRecent, type PathRound, type Prompt } from "./prompts";

/**
 * A round of Off the beaten path as the browser keeps it: ids only. The right
 * answers and the bands come from the data each time, so a new rarity table
 * never leaves a saved round with the old heights.
 */
export type PathSave = {
  /** Ids of the questions, in order. */
  prompts: string[];
  /** Country answered to each question so far. */
  answers: string[];
  /** Answers the balloon has already flown for; one behind while the last result is on screen. */
  flown: number;
  /** Questions asked lately, latest last. */
  recent: string[];
  /** The account it belongs to; absent while no account has signed in on this device. */
  owner?: string;
};

/** A new round on these questions, which join the recent ones. */
export function newPathSave(prompts: readonly Prompt[], recent: readonly string[], owner?: string): PathSave {
  return {
    prompts: prompts.map((p) => p.id),
    answers: [],
    flown: 0,
    recent: withRecent(recent, prompts),
    ...(owner !== undefined && { owner }),
  };
}

const isIds = (v: unknown): v is string[] => Array.isArray(v) && v.every((id) => typeof id === "string");

/** Reads a save back, or null if it is missing or malformed. */
export function parsePathSave(raw: unknown): PathSave | null {
  if (typeof raw !== "object" || raw === null) return null;
  const s = raw as Record<string, unknown>;
  if (
    !isIds(s.prompts) ||
    s.prompts.length !== PROMPTS_PER_ROUND ||
    !isIds(s.answers) ||
    s.answers.length > PROMPTS_PER_ROUND ||
    new Set(s.answers).size !== s.answers.length ||
    !Number.isInteger(s.flown) ||
    // The balloon is at most one flight behind the answers.
    (s.flown as number) > s.answers.length ||
    (s.flown as number) < s.answers.length - 1 ||
    !isIds(s.recent) ||
    (s.owner !== undefined && typeof s.owner !== "string")
  ) {
    return null;
  }
  return {
    prompts: s.prompts,
    answers: s.answers,
    flown: Math.max(0, s.flown as number),
    recent: s.recent.slice(-RECENT_PROMPTS),
    ...(s.owner !== undefined && { owner: s.owner as string }),
  };
}

/**
 * The save as `owner` plays on. One begun before any sign-in joins the
 * account; one of another account is dropped.
 */
export function claimPathSave(save: PathSave | null, owner: string | undefined): PathSave | null {
  if (!save || !owner || save.owner === owner) return save;
  return save.owner ? null : { ...save, owner };
}

/** The round of a save, or null when the data no longer has one of its questions or countries. */
export function restorePathRound(save: PathSave, prompts: ReadonlyMap<string, Prompt>, countryIds: ReadonlySet<string>): PathRound | null {
  const asked = save.prompts.map((id) => prompts.get(id));
  if (!asked.every((p) => p !== undefined) || !save.answers.every((id) => countryIds.has(id))) return null;
  return save.answers.reduce(answerPrompt, newPathRound(asked));
}

/** Adds the answer to the current question. Nothing changes while the last one is still to be flown. */
export function answerPath(save: PathSave, countryId: string): PathSave {
  if (save.flown < save.answers.length || save.answers.length >= PROMPTS_PER_ROUND || save.answers.includes(countryId)) return save;
  return { ...save, answers: [...save.answers, countryId] };
}

/** The player has seen the last result: the balloon flies for it. */
export function flyPath(save: PathSave): PathSave {
  return save.flown === save.answers.length ? save : { ...save, flown: save.answers.length };
}

/** Whether the player is in the middle of a round, with a question answered and something left to do. */
export function isPathUnderWay(save: PathSave): boolean {
  return save.answers.length > 0 && save.flown < PROMPTS_PER_ROUND;
}
