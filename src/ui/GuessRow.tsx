import type { ReactNode } from "react";
import { HeadingArrow } from "./HeadingArrow";
import { WAITING } from "./styles";

type Props = {
  /** Heat colour of the guess, or the target's green. */
  color: string;
  name: string;
  detail: ReactNode;
  isTarget?: boolean;
  /** Its clue has not come yet. */
  waiting?: boolean;
  /** Which way the target lies from this guess: under the detail in words, or only an arrow beside it. */
  heading?: { degrees: number; label: string; srPrefix: string; arrowOnly?: boolean };
};

/** One guess in a result list: colour swatch, country, its distance and, when given, the way to go. */
export function GuessRow({ color, name, detail, isTarget, waiting, heading }: Props) {
  return (
    <li aria-busy={waiting || undefined} className={`flex items-center gap-3 rounded-2xl bg-panel/70 px-3 py-2.5 ${isTarget ? "outline-2 outline-verdete" : ""}`}>
      <span
        className="size-5 flex-none rounded-full shadow-[inset_0_0_0_1.5px_var(--guess-edge)]"
        style={{ background: color }}
        aria-hidden="true"
      />
      <span className="flex-1 font-semibold">{name}</span>
      <span className={`flex ${heading?.arrowOnly ? "items-center gap-1.5" : "flex-col items-end"} text-[0.9375rem] whitespace-nowrap text-muted tabular-nums`}>
        <span className={waiting ? WAITING : undefined}>{detail}</span>
        {heading && (
          <span className="flex items-center gap-1 text-[0.8125rem] leading-tight">
            <span className="sr-only">{heading.srPrefix} </span>
            <HeadingArrow degrees={heading.degrees} className="text-ink" />
            <span className={heading.arrowOnly ? "sr-only" : undefined}>{heading.label}</span>
          </span>
        )}
      </span>
    </li>
  );
}
