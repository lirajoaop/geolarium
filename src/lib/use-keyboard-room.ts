"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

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

/** Where the stage and the panel sit side by side (the `split` variant of globals.css), the page does not need to move. */
export const SIDE_BY_SIDE = "(width >= 64rem) or ((width >= 56rem) and (height > 30rem))";

/** Gap kept above the stage when it is scrolled to the top, in CSS pixels. */
const KEYBOARD_MARGIN = 8;
/** After the keyboard opens, when the browser's own scrolling and the stage's shrink are over, in ms. */
const SETTLE_MS = 600;

/** Glides the page so `element` sits at the top of the screen, and checks again once things settle. Returns the cleanup. */
function glideToTop(element: HTMLElement) {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const over = new AbortController();
  /** Whether the element was already in its place, or as near as the page can scroll. */
  const glide = () => {
    const end = document.documentElement.scrollHeight - window.innerHeight;
    const place = window.scrollY + element.getBoundingClientRect().top - KEYBOARD_MARGIN;
    const top = Math.max(0, Math.min(place, end));
    if (Math.abs(top - window.scrollY) <= 2) return true;
    window.scrollTo({ top, behavior: still ? "instant" : "smooth" });
    return false;
  };
  glide();
  // The browser scrolls the focused field into view on its own as the keyboard opens, and can do it
  // after the glide above, cancelling it while the stage is still big; once the stage has shrunk the
  // page is left scrolled past it. Check again once all that has settled, and each time the stage
  // changes size after that: the browser scrolls too if the player types meanwhile.
  const settle = (e: TransitionEvent) => {
    if (e.propertyName === "width") glide();
  };
  element.addEventListener("transitionend", settle, { signal: over.signal });
  // A slow phone can still be scrolling by then, and stop short as the stage shrinks under it:
  // from there on, check each time the page stops, until it is right or the player scrolls it.
  const land = () => {
    if (glide()) window.removeEventListener("scrollend", land);
  };
  const late = window.setTimeout(() => {
    if (over.signal.aborted) return;
    window.addEventListener("scrollend", land, { signal: over.signal });
    land();
  }, SETTLE_MS);
  for (const gesture of ["touchmove", "wheel"]) {
    window.addEventListener(gesture, () => over.abort(), { signal: over.signal, passive: true });
  }
  return () => {
    window.clearTimeout(late);
    over.abort();
  };
}

/**
 * On a phone, glides the page so `element` sits at the top of the screen while the keyboard is up.
 * The stage in it is expected to shrink in CSS meanwhile (a width transition).
 */
export function useKeyboardAlign(element: RefObject<HTMLElement | null>, keyboardUp: boolean) {
  useEffect(() => {
    if (keyboardUp && element.current && !window.matchMedia(SIDE_BY_SIDE).matches) return glideToTop(element.current);
  }, [element, keyboardUp]);
}

/** On a phone, brings `element` back to the top at each new `moment` of the game; 0 is the arrival, left alone. */
export function useMomentAlign(element: RefObject<HTMLElement | null>, moment: number) {
  /** Next.js runs effects again when it shows a page it kept: the moment is not new then. */
  const seen = useRef(0);
  useEffect(() => {
    if (moment === seen.current) return;
    seen.current = moment;
    if (moment > 0 && element.current && !window.matchMedia(SIDE_BY_SIDE).matches) return glideToTop(element.current);
  }, [element, moment]);
}
