import type { ReactNode } from "react";

type Props = {
  /** Heat colour of the guess, or the target's verdigris. */
  color: string;
  name: string;
  detail: ReactNode;
  isTarget?: boolean;
};

/** One guess in a result list: colour swatch, country and its distance. */
export function GuessRow({ color, name, detail, isTarget }: Props) {
  return (
    <li className={`flex items-center gap-3 rounded-xl bg-panel px-3 py-2.5 ${isTarget ? "outline-2 outline-verdete" : ""}`}>
      <span
        className="size-5 flex-none rounded-full shadow-[inset_0_0_0_1.5px_var(--guess-edge)]"
        style={{ background: color }}
        aria-hidden="true"
      />
      <span className="flex-1 font-semibold">{name}</span>
      <span className="text-[0.9375rem] whitespace-nowrap text-muted tabular-nums">{detail}</span>
    </li>
  );
}
