import { useEffect, useEffectEvent, useRef, type FocusEvent } from "react";

/**
 * Moves the focus with `land` when a button that held it goes away, so a
 * keyboard or screen reader player is not sent back to the top of the page.
 * The button gets the props returned; `gone` turns true once it has left and
 * the place to land is on screen. A focus already elsewhere stays there.
 */
export function useFocusAfter(gone: boolean, land: () => void) {
  const held = useRef(false);
  const move = useEffectEvent(land);
  useEffect(() => {
    if (!gone || !held.current) return;
    held.current = false;
    if (document.activeElement === document.body) move();
  }, [gone]);
  return {
    onFocus: () => {
      held.current = true;
    },
    // Not called when React removes the button. When the window loses the focus, the button is still the active element.
    onBlur: (event: FocusEvent) => {
      if (document.activeElement !== event.currentTarget) held.current = false;
    },
  };
}
