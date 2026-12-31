import { CONTENT } from "@/content";
import type { Locale } from "@/engine/types";

const formats = new Map<Locale, Intl.NumberFormat>();

/** Whole metres, as each language writes them: "5.309" in Portuguese. */
export function wholeMetres(m: number, locale: Locale): string {
  let format = formats.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(CONTENT[locale].htmlLang, { maximumFractionDigits: 0, useGrouping: "always" });
    formats.set(locale, format);
  }
  return format.format(m);
}

/** A height with its unit: "5.309 m". */
export const heightText = (m: number, locale: Locale) => CONTENT[locale].path.metres(wholeMetres(m, locale));
