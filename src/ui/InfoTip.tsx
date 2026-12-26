"use client";

import { useEffect, useId, useRef, useState } from "react";

/** A round "i" button that opens a short note below it; a tap outside or Escape closes it. */
export function InfoTip({ label, text, className = "mb-2" }: { label: string; text: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Side by side there is room for the intro itself, so the tip hides from the split breakpoint up.
  return (
    <span ref={root} className={`inline-flex self-center split:hidden ${className}`}>
      <button
        type="button"
        // The ::after gives a bigger hit area than the drawn circle.
        className="relative grid size-7 cursor-pointer place-items-center rounded-full border-[1.5px] border-line-strong bg-transparent font-[Georgia,serif] text-[0.9375rem] font-semibold text-muted italic after:absolute after:-inset-2 after:content-[''] aria-expanded:border-ink aria-expanded:text-ink"
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      >
        i
      </button>
      <span id={id} role="note" className="absolute top-[calc(100%-0.25rem)] left-0 z-20 w-max max-w-[min(20rem,100%)] rounded-2xl border border-glass-edge bg-panel px-3.5 py-2.5 text-[0.9375rem] leading-[1.4] text-ink shadow-glass" hidden={!open}>
        {text}
      </span>
    </span>
  );
}
