import { describe, expect, it } from "vitest";
import { cleanNickname } from "./nickname";

describe("cleanNickname", () => {
  it.each([
    ["  Ana   Lima ", "Ana Lima"],
    ["Jo\u0061\u0303o", "João"],
    ["an\u202Ea\u200B", "ana"],
    ["🦊🌎", "🦊🌎"],
    ["x".repeat(20), "x".repeat(20)],
  ])("keeps %j as %j", (typed, kept) => expect(cleanNickname(typed)).toBe(kept));

  it.each(["", "   ", "a", "\u200B\u200B", "x".repeat(21)])("refuses %j", (typed) => expect(cleanNickname(typed)).toBeNull());
});
