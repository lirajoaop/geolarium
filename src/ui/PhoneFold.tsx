"use client";

import { useId, useState, type ReactNode } from "react";

type Props = {
  children: ReactNode;
  /** What the button says while the content is folded, and while it is open. */
  more: string;
  less: string;
  /** Names the content for screen readers when several folds on the page say the same. */
  about?: string;
};

/** Content that waits behind a button on phones, and is always open on wider screens. */
export function PhoneFold({ children, more, less, about }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const label = open ? less : more;
  return (
    <>
      <button
        type="button"
        className="min-h-11 cursor-pointer text-left text-[0.9375rem] font-semibold underline underline-offset-4 md:hidden"
        aria-expanded={open}
        aria-controls={id}
        aria-label={about && `${label}: ${about}`}
        onClick={() => setOpen((o) => !o)}
      >
        {label}
      </button>
      <div id={id} className={open ? undefined : "max-md:hidden"}>
        {children}
      </div>
    </>
  );
}
