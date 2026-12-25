import { describe, expect, it } from "vitest";
import { boardNotice } from "./board-notice";
import type { ApiFailure } from "./daily-api";

const failed = (failure: ApiFailure) => ({ failure });

describe("boardNotice", () => {
  it("says nothing before an answer or after a good one", () => {
    expect(boardNotice(null, "offline", null, true).failure).toBeUndefined();
    expect(boardNotice({}, "offline", null, false).failure).toBeUndefined();
  });

  it("says why the board failed when the list did not, also while it is read again", () => {
    expect(boardNotice(failed("offline"), undefined, null, false).failure).toBe("offline");
    expect(boardNotice(failed("offline"), undefined, null, true).failure).toBe("offline");
  });

  it("says why the board failed when the list failed for another reason", () => {
    expect(boardNotice(failed("internal"), "offline", null, false).failure).toBe("internal");
  });

  it("leaves it to the list when both failed alike", () => {
    const answer = failed("offline");
    expect(boardNotice(answer, "offline", null, false)).toEqual({ covered: answer, failure: undefined });
  });

  it("stays quiet when the list is read while the board is read again", () => {
    const answer = failed("offline");
    const { covered } = boardNotice(answer, "offline", null, true);
    expect(boardNotice(answer, undefined, covered, true).failure).toBeUndefined();
  });

  it("speaks once the board failed again, whichever is answered first", () => {
    const before = failed("offline");
    const again = failed("offline");
    const { covered } = boardNotice(before, "offline", null, true);
    // The list first.
    expect(boardNotice(again, undefined, covered, false).failure).toBe("offline");
    // The board first, while the list still shows its old failure.
    const late = boardNotice(again, "offline", covered, false);
    expect(late.failure).toBeUndefined();
    expect(boardNotice(again, undefined, late.covered, false)).toEqual({ covered: null, failure: "offline" });
  });
});
