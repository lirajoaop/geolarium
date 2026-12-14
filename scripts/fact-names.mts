/**
 * Language and currency codes that Intl.DisplayNames can't name, or names only
 * as the raw code. Read by build-geo-data.mts, which fails on any code that
 * ends up with no name.
 */
type Names = Record<string, { pt: string; en: string }>;

/** Keyed by the code in world-countries (ISO 639-3) or the 2-letter code Intl canonicalizes it to. */
export const LANGUAGE_NAMES: Names = {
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

/** Keyed by ISO 4217 code (or the dataset's code for currencies outside it), capitalized like Intl's names. */
export const CURRENCY_NAMES: Names = {
  KID: { pt: "Dólar de Kiribati", en: "Kiribati Dollar" },
  TVD: { pt: "Dólar tuvaluano", en: "Tuvaluan Dollar" },
  ZWB: { pt: "Bônus do Zimbábue", en: "Zimbabwean Bonds" },
};
