"use client";

import { Children, useId, useState, type ReactNode } from "react";
import type { Content } from "@/content";

/** Guesses left in view when the list folds. */
const KEPT = 3;
/** Folding fewer than this would save no more than the button takes. */
const MIN_FOLDED = 2;

type Props = {
  /** One GuessRow per guess. */
  children: ReactNode;
  /** The round is over: on a phone the list folds, to leave the rest of the page closer. */
  over: boolean;
  t: Content["result"];
};

/** The guesses of a round, one per row. */
export function GuessList({ children, over, t }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const count = Children.count(children);
  const folds = over && count >= KEPT + MIN_FOLDED;
  return (
    <>
      <ol id={id} className={`grid gap-1.5 ${folds && !open ? "max-split:[&>li:nth-child(n+4)]:hidden" : ""}`}>
        {children}
      </ol>
      {folds && (
        <button
          type="button"
          className="mt-1 min-h-11 cursor-pointer font-semibold underline underline-offset-4 split:hidden"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? t.fewerGuesses : t.allGuesses(count)}
        </button>
      )}
    </>
  );
}
