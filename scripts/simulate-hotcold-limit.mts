/**
 * Simulates Hot/Cold rounds over the distance matrix to pick the guess limit
 * (`HOTCOLD_GUESS_LIMIT` in src/engine/overtime.ts). Every country is played
 * as the target many times by simulated players of a few skill levels; the
 * report gives, for each limit, the share of rounds won within it.
 *
 * Run with `node scripts/simulate-hotcold-limit.mts [rounds-per-target]`.
 * Seeded, so the same data always gives the same report.
 *
 * The player model: after each guess the game shows the border-to-border
 * distance to the target. A player keeps the countries that fit what they have
 * seen and guesses one of them. Nobody knows every distance by heart, so a
 * clue of `d` km is read loosely: a country fits when its distance to the
 * guess is within `slack + spread * d` of `d`. When nothing fits, the player
 * guesses the country that misses the clues by the least. Openers are any
 * country, at random.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createDistanceLookup, type DistanceMatrix } from "../src/engine/distance.ts";

type Player = {
  name: string;
  /** How many clues the player weighs: the closest guesses so far, or all of them. */
  clues: number | "all";
  /** Fixed tolerance, in km, on every clue. */
  slack: number;
  /** Tolerance that grows with the distance read, as a share of it. */
  spread: number;
};

const PLAYERS: Player[] = [
  { name: "all clues, ±10%", clues: "all", slack: 150, spread: 0.1 },
  { name: "all clues, ±25%", clues: "all", slack: 300, spread: 0.25 },
  { name: "all clues, ±40%", clues: "all", slack: 500, spread: 0.4 },
  { name: "2 warmest, ±25%", clues: 2, slack: 300, spread: 0.25 },
  { name: "warmest, ±15%", clues: 1, slack: 200, spread: 0.15 },
  { name: "warmest, ±25%", clues: 1, slack: 300, spread: 0.25 },
  { name: "warmest, ±40%", clues: 1, slack: 500, spread: 0.4 },
];

/**
 * The player the limit is chosen for. Weighing every clue at once against
 * every country is more than anyone does in their head; a good player hops
 * from the warmest guess so far, reading its distance roughly right.
 */
const REFERENCE = "warmest, ±25%";
const TARGET_SHARE = [0.7, 0.8] as const;
const LIMITS = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20];
/** Rounds still unsolved after this many guesses count as lost. */
const GIVE_UP_AT = 60;

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const matrix: DistanceMatrix = JSON.parse(readFileSync(join(root, "src/data/distances.json"), "utf8"));
const n = matrix.ids.length;
const between = createDistanceLookup(matrix);
/** Looked up millions of times, so spread out by position. */
const table = matrix.ids.flatMap((a) => matrix.ids.map((b) => between(a, b)));
const dist = (a: number, b: number) => table[a * n + b];

/** Guesses one player needs to find `target` (GIVE_UP_AT + 1 when they never do). */
function playRound(player: Player, target: number, rng: () => number): number {
  const seen: { guess: number; km: number }[] = [];
  const guessed = new Set<number>();
  let guess = Math.floor(rng() * n);
  for (let count = 1; count <= GIVE_UP_AT; count++) {
    if (guess === target) return count;
    guessed.add(guess);
    seen.push({ guess, km: dist(guess, target) });

    const clues =
      player.clues === "all" ? seen : [...seen].sort((a, b) => a.km - b.km).slice(0, player.clues);
    const fitting: number[] = [];
    let leastMiss = Infinity;
    let leastMissing: number[] = [];
    for (let c = 0; c < n; c++) {
      if (guessed.has(c)) continue;
      let miss = 0;
      for (const { guess: g, km } of clues) {
        const off = Math.abs(dist(g, c) - km) - (player.slack + player.spread * km);
        if (off > 0) miss += off;
      }
      if (miss === 0) fitting.push(c);
      else if (miss < leastMiss) [leastMiss, leastMissing] = [miss, [c]];
      else if (miss === leastMiss) leastMissing.push(c);
    }
    const pool = fitting.length > 0 ? fitting : leastMissing;
    guess = pool[Math.floor(rng() * pool.length)];
  }
  return GIVE_UP_AT + 1;
}

const roundsPerTarget = Number(process.argv[2] ?? 200);
const pct = (x: number) => `${(x * 100).toFixed(1)}%`.padStart(6);

console.log(`${n} targets × ${roundsPerTarget} rounds per player\n`);
console.log(["player".padEnd(18), "median", "p75", "p90", ...LIMITS.map((l) => `≤${l}`.padStart(6))].join(" "));

let chosen: number | null = null;
for (const player of PLAYERS) {
  const rng = createRng(0x9e01 + PLAYERS.indexOf(player));
  const counts: number[] = [];
  for (let target = 0; target < n; target++) {
    for (let r = 0; r < roundsPerTarget; r++) counts.push(playRound(player, target, rng));
  }
  counts.sort((a, b) => a - b);
  const at = (q: number) => counts[Math.floor(q * (counts.length - 1))];
  const within = (limit: number) => counts.filter((c) => c <= limit).length / counts.length;
  console.log(
    [
      player.name.padEnd(18),
      String(at(0.5)).padStart(6),
      String(at(0.75)).padStart(3),
      String(at(0.9)).padStart(3),
      ...LIMITS.map((l) => pct(within(l))),
    ].join(" "),
  );
  if (player.name === REFERENCE) {
    chosen = LIMITS.find((l) => within(l) >= TARGET_SHARE[0] && within(l) <= TARGET_SHARE[1]) ?? null;
  }
}

console.log(
  `\nSmallest limit that puts ${pct(TARGET_SHARE[0]).trim()}–${pct(TARGET_SHARE[1]).trim()} of "${REFERENCE}" rounds within it: ${chosen ?? "none"}`,
);
