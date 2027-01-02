import { canReachSummit, drawable, placeOf, PROMPTS_PER_ROUND, type Prompt, type PromptKind } from "./prompts";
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

/** The kind a question counts as, from its id: "language" of "language:spa", and "larger" of "higher:JPN" too. */
const kindOf = (id: string) => placeOf(id.split(":")[0] as PromptKind);

/**
 * The lists the day's questions come from, by name: a kind with enough
 * questions has one of its own, and the others share one. The order of `ids`
 * doesn't matter. Area and relief count as one kind.
 */
function listsOf(ids: readonly string[]): Map<string, string[]> {
  const byKind = new Map<string, string[]>();
  // Compared by code unit, never by the rules of a language.
  for (const id of [...ids].sort()) byKind.set(kindOf(id), [...(byKind.get(kindOf(id)) ?? []), id]);
  const hasOwnList = (kind: string) => byKind.get(kind)!.length >= RETURN_DAYS;
  const kinds = [...byKind.keys()];
  const lists = new Map([
    [SHARED, kinds.filter((kind) => !hasOwnList(kind)).flatMap((kind) => byKind.get(kind)!)],
    ...kinds.filter(hasOwnList).map((kind) => [kind, byKind.get(kind)!] as const),
  ]);
  for (const [name, items] of lists) if (items.length < RETURN_DAYS) lists.delete(name);
  if (lists.size < PROMPTS_PER_ROUND) {
    throw new Error(`Only ${lists.size} lists of ${RETURN_DAYS} questions or more, for ${PROMPTS_PER_ROUND} a day`);
  }
  return lists;
}

/**
 * What a list may ask on a day out of its turn, in the order to try: nothing
 * whose turn comes less than `RETURN_DAYS` before or after. Other days' stand-ins
 * are not looked at: with the data as it is, the test finds none that close.
 */
function standIns(items: readonly string[], name: string, day: number): string[] {
  const near = new Set<string>();
  for (let d = Math.max(0, day - RETURN_DAYS + 1); d < day + RETURN_DAYS; d++) near.add(itemOfDay(items, name, d));
  return shuffle(items, createRng(hashString(`climb:${name}:${day}:instead`))).filter((id) => !near.has(id));
}

/**
 * The day's questions, drawn from the ones that may be, the same for everyone:
 * five kinds, each from a different list, none asked in the last days. When no
 * five answers reach the summit, one question gives its place to another of its
 * list. Any day costs about the same. The Go service draws the same ones: both
 * sides are tested against `server/internal/daily/testdata/climb-days.json`.
 */
export function dailyPrompts(prompts: readonly Prompt[], day: number): Prompt[] {
  const byId = new Map(drawable(prompts).map((p) => [p.id, p]));
  const lists = listsOf([...byId.keys()]);
  const names = shuffle([...lists.keys()], createRng(hashString(`climb:${day}`))).slice(0, PROMPTS_PER_ROUND);
  const round = names.map((name) => byId.get(itemOfDay(lists.get(name)!, name, day))!);
  if (canReachSummit(round)) return round;
  for (const [place, name] of names.entries()) {
    for (const id of standIns(lists.get(name)!, name, day)) {
      const changed = round.map((prompt, i) => (i === place ? byId.get(id)! : prompt));
      if (canReachSummit(changed)) return changed;
    }
  }
  return round;
}
