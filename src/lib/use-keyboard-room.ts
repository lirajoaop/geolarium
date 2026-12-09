"use client";

import { useEffect, useState, type RefObject } from "react";

/** Room left on screen while the on-screen keyboard is up, in CSS pixels. */
export type KeyboardRoom = {
  /** Height of the part of the page the player can still see. */
  visible: number;
  /** Height the keyboard covers without the page being resized (iOS), so the page can scroll that far. */
  covered: number;
};

/** Below this share of the screen, the visual viewport is shrunk by a keyboard, not by browser chrome. */
const KEYBOARD_SHARE = 0.75;

/**
 * Whether the guess field inside `root` has focus with the on-screen keyboard up,
 * and how much of the page is left above the keyboard. Null otherwise.
 */
export function useKeyboardRoom(root: RefObject<HTMLElement | null>): KeyboardRoom | null {
  const [room, setRoom] = useState<KeyboardRoom | null>(null);

  useEffect(() => {
    const element = root.current;
    const viewport = window.visualViewport;
    if (!element || !viewport || !window.matchMedia("(pointer: coarse)").matches) return;
    let frame = 0;

    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const active = document.activeElement;
        const typing = active instanceof HTMLInputElement && element.contains(active);
        const keyboard = viewport.height < window.screen.height * KEYBOARD_SHARE;
        if (!typing || !keyboard) {
          setRoom(null);
          return;
        }
        const visible = Math.round(viewport.height);
        const covered = Math.max(0, Math.round(window.innerHeight - viewport.height));
        setRoom((prev) => (prev?.visible === visible && prev.covered === covered ? prev : { visible, covered }));
      });
    };

    element.addEventListener("focusin", measure);
    element.addEventListener("focusout", measure);
    viewport.addEventListener("resize", measure);
    return () => {
      element.removeEventListener("focusin", measure);
      element.removeEventListener("focusout", measure);
      viewport.removeEventListener("resize", measure);
      cancelAnimationFrame(frame);
    };
  }, [root]);

  return room;
}
