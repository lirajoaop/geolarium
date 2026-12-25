import { describe, expect, it } from "vitest";
import { boardNotice } from "./board-notice";
import type { ApiFailure } from "./daily-api";

const failed = (failure: ApiFailure) => ({ failure });

describe("boardNotice", () => {
  it("says nothing before an answer or after a good one", () => {
    expect(boardNotice(null, "offline", null).failure).toBeUndefined();
    expect(boardNotice({}, "offline", null).failure).toBeUndefined();
  });

  it("says why the board failed when the list did not", () => {
    expect(boardNotice(failed("offline"), undefined, null).failure).toBe("offline");
  });

  it("says why the board failed when the list failed for another reason", () => {
    expect(boardNotice(failed("internal"), "offline", null).failure).toBe("internal");
  });

  it("leaves it to the list when both failed alike", () => {
    const answer = failed("offline");
    expect(boardNotice(answer, "offline", null)).toEqual({ covered: answer, failure: undefined });
  });

  it("stays quiet when the list is read before the board is answered again", () => {
    const answer = failed("offline");
    const { covered } = boardNotice(answer, "offline", null);
    expect(boardNotice(answer, undefined, covered).failure).toBeUndefined();
  });

  it("speaks again when the board fails once more and the list does not", () => {
    const { covered } = boardNotice(failed("offline"), "offline", null);
    expect(boardNotice(failed("offline"), undefined, covered).failure).toBe("offline");
  });
});
