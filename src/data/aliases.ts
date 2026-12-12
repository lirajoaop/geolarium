/**
 * Nicknames players type that the dataset doesn't carry, keyed by alpha-3.
 * Add to this list whenever a reasonable guess is rejected.
 */
export const EXTRA_ALIASES: Record<string, readonly string[]> = {
  USA: ["EUA", "USA", "America", "Estados Unidos da América"],
  GBR: ["Reino Unido", "UK", "Grã-Bretanha", "Great Britain", "Inglaterra", "England"],
  NLD: ["Países Baixos", "Holanda", "Holland"],
  CIV: ["Côte d'Ivoire", "Costa do Marfim", "Ivory Coast"],
  CZE: ["Tchéquia", "República Tcheca", "Czech Republic"],
  MMR: ["Birmânia", "Burma"],
  SWZ: ["Suazilândia", "Swaziland"],
  MKD: ["Macedônia", "Macedonia"],
  COD: ["RDC", "DRC", "Congo-Kinshasa"],
  COG: ["Congo-Brazzaville"],
  PRK: ["Coreia do Norte", "North Korea"],
  KOR: ["Coreia do Sul", "South Korea"],
  ARE: ["Emirados", "UAE"],
  VAT: ["Vaticano", "Vatican"],
  TLS: ["Timor-Leste", "East Timor"],
  CPV: ["Cabo Verde", "Cape Verde"],
  TWN: ["Formosa", "Taiwã"],
  UNK: ["Kossovo"],
};
