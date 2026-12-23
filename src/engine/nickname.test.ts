import { describe, expect, it } from "vitest";
import { cleanNickname } from "./nickname";

describe("cleanNickname", () => {
  it.each([
    ["  Ana   Lima ", "Ana Lima"],
    ["Jo\u0061\u0303o", "João"],
    ["an\u202Ea\u200B", "ana"],
    ["🦊🌎", "🦊🌎"],
    ["an\uD83Ea\uDD8A", "ana"],
    ["a\tb\u200B c", "a b c"],
    ["a \u200B b", "a b"],
    ["x".repeat(20), "x".repeat(20)],
  ])("keeps %j as %j", (typed, kept) => expect(cleanNickname(typed)).toBe(kept));

  it.each(["", "   ", "a", "\u200B\u200B", "e\u200B\u0301", "\uD83E\uD83E", "x".repeat(21)])("refuses %j", (typed) => expect(cleanNickname(typed)).toBeNull());

  it.each(["Zoe\u200B\u0308", "a \u200B b", "\uFEFF ana \u2003 lima", "\u0958\u0958", "an\uDD8Aa\u0301"])(
    "leaves %j alone once cleaned, so it reads back as it was saved",
    (typed) => {
      const kept = cleanNickname(typed)!;
      expect(kept).not.toBeNull();
      expect(cleanNickname(kept)).toBe(kept);
    },
  );
});
