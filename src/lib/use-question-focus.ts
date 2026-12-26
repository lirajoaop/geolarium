import { useEffect, useRef } from "react";

/**
 * Moves the focus to a question when a button opens it, and back to the button
 * when it is dismissed, unless the answer has already taken it elsewhere. The question's element needs `tabIndex={-1}`.
 */
export function useQuestionFocus(asking: boolean) {
  const opener = useRef<HTMLButtonElement>(null);
  const question = useRef<HTMLDivElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    // Next.js runs effects again when it shows a page it kept: nothing was asked or dismissed then.
    if (asking === asked.current) return;
    asked.current = asking;
    if (asking) question.current?.focus();
    else if (document.activeElement === document.body) opener.current?.focus();
  }, [asking]);
  return { opener, question };
}
