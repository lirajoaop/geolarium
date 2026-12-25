"use client";

import { useState } from "react";
import { BUTTON_PRIMARY } from "./styles";

/** Shares a text through the phone's own sheet, or copies it. */
export function ShareButton({ text, label, copied: done }: { text: string; label: string; copied: string }) {
  const [copied, setCopied] = useState(false);

  async function share() {
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ text });
        return;
      } catch {
        // Cancelled or unsupported: fall back to the clipboard.
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {}
  }

  return (
    <button type="button" className={BUTTON_PRIMARY} onClick={share}>
      {copied ? done : label}
    </button>
  );
}
