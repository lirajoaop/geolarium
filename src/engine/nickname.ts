/** Shortest and longest nickname, in characters. */
export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 20;

/** Invisible characters, and halves of a character that no database stores. */
const STRIPPED = /[\p{Cc}\p{Cf}\p{Cs}]/gu;

/**
 * A nickname as it is kept: single spaces, none at the ends, and no invisible
 * characters. Null when it is too short or too long. One already cleaned comes
 * back the same.
 */
export function cleanNickname(typed: string): string | null {
  // Letters and accents, or spaces, may only meet once what was between them is gone.
  const name = typed.replace(/\s/gu, " ").replace(STRIPPED, "").normalize("NFC").replace(/ +/g, " ").trim();
  const { length } = [...name];
  return length >= NICKNAME_MIN && length <= NICKNAME_MAX ? name : null;
}
