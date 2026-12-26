import { useRef, useState, type ReactNode } from "react";
import type { Round } from "@/engine/round";
import type { Locale } from "@/engine/types";

/** Why a guess was not taken, or null when it was. `offline` and `closed` come from the daily server. */
export type GuessResult = "repeated" | "finished" | "offline" | "closed" | "unauthorized" | null;

/** The message to show for a guess that was not taken. */
export function guessMessage(
  result: GuessResult,
  t: { repeated: string; offline: string; closed: string; unauthorized: string },
): string | null {
  if (result === "repeated") return t.repeated;
  if (result === "offline") return t.offline;
  if (result === "closed") return t.closed;
  if (result === "unauthorized") return t.unauthorized;
  return null;
}

/** What a hint or a surrender returns: why it was not taken, or nothing when it was (or when nothing can fail). */
export type MoveResult = GuessResult | void;

/** Runs a hint or a surrender, one at a time, and keeps the message of its failure, if any, to show. */
export function useMoveMessage(t: Parameters<typeof guessMessage>[1]) {
  const [message, setMessage] = useState<string | null>(null);
  const running = useRef(false);
  async function run(move: () => MoveResult | Promise<MoveResult>) {
    if (running.current) return;
    running.current = true;
    setMessage(null);
    try {
      setMessage(guessMessage((await move()) ?? null, t));
    } finally {
      running.current = false;
    }
  }
  return [message, run] as const;
}

/** What a mode's board needs to play one round, daily or free. */
export type BoardProps = {
  locale: Locale;
  round: Round;
  /** Guesses before overtime. */
  limit: number;
  /** Plays a guess; returns why it was not taken, if so. The daily server answers asynchronously. */
  onGuess: (id: string) => GuessResult | Promise<GuessResult>;
  onHint: () => MoveResult | Promise<MoveResult>;
  onGiveUp: () => MoveResult | Promise<MoveResult>;
  /** Shown above the field while the round is in play. */
  notice?: ReactNode;
  /** Shown once the round has ended, above the country sheet. */
  result: ReactNode;
  /** The page carries the intro in a tip on phones, so the board leaves it out there. */
  introInTip?: boolean;
};
