import { drawable, PROMPTS_PER_ROUND, type Prompt } from "./prompts";
import { createRng, hashString, shuffle } from "./random";

/** A question comes back this many days later at the soonest. */
export const RETURN_DAYS = 10;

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

/** The list shared by the kinds with fewer than `RETURN_DAYS` questions. */
const SHARED = "shared";

/** The part of a question's id that says its kind: "language" of "language:spa". */
const kindOf = (id: string) => id.split(":")[0];

/**
 * Ids of the day's questions, drawn from `ids`, the same for everyone: five kinds, none asked in
 * the last days. A kind with enough questions has a list of its own, and the
 * others share one; each of the day's questions comes from a different list.
 * The order of `ids` doesn't matter, and any day costs the same. The Go service draws the
 * same ones: both sides are tested against
 * `server/internal/daily/testdata/climb-days.json`.
 */
export function dailyPromptIds(ids: readonly string[], day: number): string[] {
  const byKind = new Map<string, string[]>();
  // Compared by code unit, never by the rules of a language.
  for (const id of [...ids].sort()) byKind.set(kindOf(id), [...(byKind.get(kindOf(id)) ?? []), id]);
  const hasOwnList = (kind: string) => byKind.get(kind)!.length >= RETURN_DAYS;
  const kinds = [...byKind.keys()];
  const lists = new Map([
    [SHARED, kinds.filter((kind) => !hasOwnList(kind)).flatMap((kind) => byKind.get(kind)!)],
    ...kinds.filter(hasOwnList).map((kind) => [kind, byKind.get(kind)!] as const),
  ]);
  const names = [...lists.keys()].filter((name) => lists.get(name)!.length >= RETURN_DAYS);
  if (names.length < PROMPTS_PER_ROUND) {
    throw new Error(`Only ${names.length} lists of ${RETURN_DAYS} questions or more, for ${PROMPTS_PER_ROUND} a day`);
  }
  return shuffle(names, createRng(hashString(`climb:${day}`)))
    .slice(0, PROMPTS_PER_ROUND)
    .map((name) => itemOfDay(lists.get(name)!, name, day));
}

/** The day's questions, drawn from the ones that may be. */
export function dailyPrompts(prompts: readonly Prompt[], day: number): Prompt[] {
  const byId = new Map(drawable(prompts).map((p) => [p.id, p]));
  return dailyPromptIds([...byId.keys()], day).map((id) => byId.get(id)!);
}
