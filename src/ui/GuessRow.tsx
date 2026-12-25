import type { ReactNode } from "react";
import { HeadingArrow } from "./HeadingArrow";

type Props = {
  /** Heat colour of the guess, or the target's green. */
  color: string;
  name: string;
  detail: ReactNode;
  isTarget?: boolean;
  /** Which way the target lies from this guess, shown under the detail. */
  heading?: { degrees: number; label: string; srPrefix: string };
};

/** One guess in a result list: colour swatch, country, its distance and, when given, the way to go. */
export function GuessRow({ color, name, detail, isTarget, heading }: Props) {
  return (
    <li className={`flex items-center gap-3 rounded-2xl bg-panel/70 px-3 py-2.5 ${isTarget ? "outline-2 outline-verdete" : ""}`}>
      <span
        className="size-5 flex-none rounded-full shadow-[inset_0_0_0_1.5px_var(--guess-edge)]"
        style={{ background: color }}
        aria-hidden="true"
      />
      <span className="flex-1 font-semibold">{name}</span>
      <span className="flex flex-col items-end text-[0.9375rem] whitespace-nowrap text-muted tabular-nums">
        <span>{detail}</span>
        {heading && (
          <span className="flex items-center gap-1 text-[0.8125rem] leading-tight">
            <span className="sr-only">{heading.srPrefix} </span>
            <HeadingArrow degrees={heading.degrees} className="text-ink" />
            {heading.label}
          </span>
        )}
      </span>
    </li>
  );
}
