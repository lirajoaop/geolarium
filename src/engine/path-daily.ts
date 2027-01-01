import { PROMPTS_PER_ROUND, type Prompt } from "./prompts";
import { createRng, hashString, shuffle } from "./random";

/** A question comes back this many days later at the soonest. */
export const RETURN_DAYS = 5;
/** Days in a turn of the kinds with too few questions to come every day; at most one of them a day. */
const SELDOM_TURN = 6;
/** A day of that turn with none of them. */
const NONE = "";

/**
 * The item of the day in an endless turn through the list. Each turn deals the
 * same order again, shuffled only inside groups small enough for an item to
 * stay `RETURN_DAYS` away from itself, also from one turn to the next.
 */
function itemOfDay(items: readonly string[], name: string, day: number): string {
  const n = items.length;
  const turn = Math.floor(day / n);
  const position = day - turn * n;
  const size = n - RETURN_DAYS + 1;
  const start = position - (position % size);
  const group = shuffle(items, createRng(hashString(`climb:${name}`))).slice(start, start + size);
  return shuffle(group, createRng(hashString(`climb:${name}:${turn}:${start}`)))[position - start];
}

/** The part of a question's id that says its kind: "language" of "language:spa". */
const kindOf = (id: string) => id.split(":")[0];

/**
 * Ids of the day's questions, the same for everyone: five kinds, none asked in
 * the last days. The order of `ids` doesn't matter, and any day costs the
 * same. The Go service draws the same ones: both sides are tested against
 * `server/internal/daily/testdata/climb-days.json`.
 */
export function dailyPromptIds(ids: readonly string[], day: number): string[] {
  const byKind = new Map<string, string[]>();
  // Compared by code unit, never by the rules of a language.
  for (const id of [...ids].sort()) byKind.set(kindOf(id), [...(byKind.get(kindOf(id)) ?? []), id]);
  const usual = [...byKind.keys()].filter((kind) => byKind.get(kind)!.length >= RETURN_DAYS);
  if (usual.length < PROMPTS_PER_ROUND) throw new Error(`Only ${usual.length} kinds of question for every day`);
  const seldom = [...byKind.keys()].filter((kind) => !usual.includes(kind)).flatMap((kind) => byKind.get(kind)!);
  while (seldom.length < SELDOM_TURN) seldom.push(NONE);

  const rng = createRng(hashString(`climb:${day}`));
  const kinds = shuffle(usual, rng).slice(0, PROMPTS_PER_ROUND);
  const round = kinds.map((kind) => itemOfDay(byKind.get(kind)!, kind, day));
  const guest = itemOfDay(seldom, "seldom", day);
  if (guest !== NONE) round[Math.floor(rng() * PROMPTS_PER_ROUND)] = guest;
  return round;
}

/** The day's questions. */
export function dailyPrompts(prompts: readonly Prompt[], day: number): Prompt[] {
  const byId = new Map(prompts.map((p) => [p.id, p]));
  return dailyPromptIds([...byId.keys()], day).map((id) => byId.get(id)!);
}
