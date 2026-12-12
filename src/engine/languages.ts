import { LANGUAGE_NAMES } from "../data/language-names";
import type { Locale } from "./types";

const TAGS: Record<Locale, string> = { pt: "pt-BR", en: "en" };

/** Display name for one language code, from the hand-written table or Intl. Falls back to the code. */
export function languageName(code: string, locale: Locale): string {
  const manual = LANGUAGE_NAMES[code]?.[locale];
  if (manual) return manual;
  try {
    const name = new Intl.DisplayNames([TAGS[locale]], { type: "language", fallback: "none" }).of(code);
    return name ?? code;
  } catch {
    return code;
  }
}
