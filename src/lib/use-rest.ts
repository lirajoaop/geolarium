import { useState } from "react";

/** Once the outcome of an action is on screen, how long the buttons it brings ignore taps: the second one of a double tap would land on them. */
const REST_MS = 400;

function createRest() {
  let since = -Infinity;
  return {
    start: () => {
      // A slow phone can take longer than the rest itself to draw the outcome, so the count starts after that.
      since = Infinity;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          since = performance.now();
        }),
      );
    },
    /** `touched` is when the finger did it: a busy page hears about it later. */
    on: (touched: number) => touched - since < REST_MS,
  };
}

export const useRest = () => useState(createRest)[0];
