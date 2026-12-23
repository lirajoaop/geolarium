/** Shortest and longest nickname, in characters. */
export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 20;

/**
 * A nickname as it is kept: single spaces, none at the ends, and no invisible
 * characters. Null when it is too short or too long.
 */
export function cleanNickname(typed: string): string | null {
  const name = typed.normalize("NFC").replace(/\s+/gu, " ").replace(/[\p{Cc}\p{Cf}]/gu, "").trim();
  const { length } = [...name];
  return length >= NICKNAME_MIN && length <= NICKNAME_MAX ? name : null;
}
