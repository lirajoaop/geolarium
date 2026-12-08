import { describe, expect, it } from "vitest";
import { INTERVALS, isDue, isMastered, MAX_BOX, review } from "./leitner";

describe("review", () => {
  it("puts a first right answer in box 1, due the next day", () => {
    expect(review(undefined, true, 10)).toEqual({ box: 1, due: 10 + INTERVALS[0] });
  });

  it("moves up one box per right answer and spaces reviews out", () => {
    const card = review({ box: 2, due: 10 }, true, 10);
    expect(card).toEqual({ box: 3, due: 10 + INTERVALS[2] });
  });

  it("caps at the last box", () => {
    expect(review({ box: MAX_BOX, due: 10 }, true, 10).box).toBe(MAX_BOX);
  });

  it("sends a wrong answer back to box 1", () => {
    expect(review({ box: 4, due: 10 }, false, 10)).toEqual({ box: 1, due: 11 });
  });
});

describe("isDue and isMastered", () => {
  it("treats unseen cards as due and not mastered", () => {
    expect(isDue(undefined, 0)).toBe(true);
    expect(isMastered(undefined)).toBe(false);
  });

  it("is due on or after its date", () => {
    expect(isDue({ box: 2, due: 5 }, 4)).toBe(false);
    expect(isDue({ box: 2, due: 5 }, 5)).toBe(true);
  });

  it("counts box 4 and up as mastered", () => {
    expect(isMastered({ box: 3, due: 0 })).toBe(false);
    expect(isMastered({ box: 4, due: 0 })).toBe(true);
  });
});
