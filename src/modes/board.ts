import type { ReactNode } from "react";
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

/** What a mode's board needs to play one round, daily or free. */
export type BoardProps = {
  locale: Locale;
  round: Round;
  /** Guesses before overtime. */
  limit: number;
  /** Plays a guess; returns why it was not taken, if so. The daily server answers asynchronously. */
  onGuess: (id: string) => GuessResult | Promise<GuessResult>;
  onHint: () => void;
  onGiveUp: () => void;
  /** Shown once the round has ended, above the country sheet. */
  result: ReactNode;
  /** The page title carries the intro as a tip on phones, so the board leaves it out there. */
  introInTitle?: boolean;
};
