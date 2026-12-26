"use client";

import { Children, useId, useState, type ReactNode } from "react";
import type { Content } from "@/content";

/** Guesses left in view when the list folds. */
const KEPT = 3;
/** Tailwind needs the classes whole: past the first KEPT rows, and before the last KEPT. */
const FOLD = {
  first: "max-split:[&>li:nth-child(n+4)]:hidden",
  last: "max-split:[&>li:nth-last-child(n+4)]:hidden",
};
/** Folding fewer than this would save no more than the button takes. */
const MIN_FOLDED = 2;

type Props = {
  /** One GuessRow per guess. */
  children: ReactNode;
  /** The round is over: on a phone the list folds, to leave the rest of the page closer. */
  over: boolean;
  /** The end of the list worth keeping: the first rows when they are ranked, the last when in order of play. */
  keep: keyof typeof FOLD;
  t: Content["result"];
};

/** The guesses of a round, one per row. */
export function GuessList({ children, over, keep, t }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const count = Children.count(children);
  const folds = over && count >= KEPT + MIN_FOLDED;
  return (
    <>
      <ol id={id} className={`grid gap-1.5 ${folds && !open ? FOLD[keep] : ""}`}>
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
