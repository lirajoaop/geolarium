import type { ReactNode } from "react";
import type { Round } from "@/engine/round";
import type { Locale } from "@/engine/types";

/** What a mode's board needs to play one round, daily or free. */
export type BoardProps = {
  locale: Locale;
  round: Round;
  /** Guesses before overtime. */
  limit: number;
  /** Plays a guess; returns the error key, if any. */
  onGuess: (id: string) => "repeated" | "finished" | null;
  onHint: () => void;
  onGiveUp: () => void;
  /** Shown once the round has ended, above the country sheet. */
  result: ReactNode;
  /** The page title carries the intro as a tip on phones, so the board leaves it out there. */
  introInTitle?: boolean;
};
