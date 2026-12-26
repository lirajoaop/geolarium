import { useEffect, useRef } from "react";

/**
 * Moves the focus to a question when a button opens it, and back to the button
 * when it is dismissed. The question's element needs `tabIndex={-1}`.
 */
export function useQuestionFocus(asking: boolean) {
  const opener = useRef<HTMLButtonElement>(null);
  const question = useRef<HTMLDivElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (asking) question.current?.focus();
    else if (asked.current) opener.current?.focus();
    asked.current = asking;
  }, [asking]);
  return { opener, question };
}
