import type { Locale } from "../engine/types";

/**
 * Language codes that Intl.DisplayNames can't name, or names it only as the raw code.
 * Keyed by the code in countries.json (ISO 639-3) or a 2-letter code.
 */
export const LANGUAGE_NAMES: Record<string, Record<Locale, string>> = {
  bar: { pt: "bávaro", en: "Bavarian" },
  bjz: { pt: "crioulo beliziano", en: "Belizean Creole" },
  ber: { pt: "berbere", en: "Berber" },
  bwg: { pt: "barwe", en: "Barwe" },
  hgm: { pt: "haillom", en: "Haillom" },
  hif: { pt: "hindi de Fiji", en: "Fiji Hindi" },
  jam: { pt: "crioulo jamaicano", en: "Jamaican Creole English" },
  kck: { pt: "calanga", en: "Kalanga" },
  khi: { pt: "línguas khoisan", en: "Khoisan languages" },
  kwn: { pt: "cuangali", en: "Kwangali" },
  lb: { pt: "luxemburguês", en: "Luxembourgish" },
  ndc: { pt: "ndau", en: "Ndau" },
  nr: { pt: "ndebele do sul", en: "South Ndebele" },
  nzs: { pt: "língua de sinais da Nova Zelândia", en: "New Zealand Sign Language" },
  pov: { pt: "crioulo da Guiné-Bissau", en: "Upper Guinea Creole" },
  smi: { pt: "línguas sami", en: "Sami languages" },
  ss: { pt: "suázi", en: "Swati" },
  toi: { pt: "tonga (Zâmbia)", en: "Tonga (Zambia)" },
  ve: { pt: "venda", en: "Venda" },
  zdj: { pt: "comorense", en: "Comorian" },
  zib: { pt: "língua de sinais do Zimbábue", en: "Zimbabwe Sign Language" },
};
