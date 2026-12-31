import type { Locale } from "@/engine/types";

/** Articles that go before country names in a sentence, by country id. The ones left out take none. */
const PT: Record<"o" | "a" | "os" | "as", string> = {
  o: "AFG AZE BDI BEN BHR BRA BTN CAN CHL COG DJI ECU EGY GAB HTI IRN IRQ JPN KAZ KEN KGZ KHM KWT LAO LBN LKA LSO MAR MEX MLI MWI NER NPL PAK PAN PER PRY QAT GBR SDN SEN SSD SUR TCD TGO TJK TKM UNK URY UZB VNM YEM ZWE",
  a: "ALB ARG ARM AUS AUT BEL BGR BIH BLR BOL CAF CHE CHN CIV COD COL CRI CZE DEU DMA DNK DOM DZA ERI ESP EST ETH FIN FRA FSM GEO GIN GMB GNB GNQ GRC GTM GUY HRV HUN IDN IND IRL ISL ITA JAM JOR KOR LBR LBY LTU LVA MDA MKD MNG MRT MYS NAM NGA NIC NOR NZL PNG POL PRK PSE ROU RUS SAU SOM SRB SVK SVN SWE SYR THA TUN TUR TZA UKR VAT VEN ZAF ZMB",
  os: "ARE NLD USA",
  as: "BHS COM MDV MHL PHL SLB SYC",
};

/** Portuguese names used on their own ("Portugal", "Angola"); listed so a new country is never forgotten. */
export const PT_BARE =
  "AGO AND ATG BFA BGD BLZ BRB BRN BWA CMR CPV CUB CYP FJI GHA GRD HND ISR KIR KNA LCA LIE LUX MCO MDG MLT MMR MNE MOZ MUS NRU OMN PLW PRT RWA SGP SLE SLV SMR STP SWZ TLS TON TTO TUV TWN UGA VCT VUT WSM";

const EN = "ARE BHS CAF COG COM DOM GBR GMB MDV MHL NLD PHL SLB SYC USA";

const byCountry: Record<Locale, Map<string, string>> = {
  pt: new Map(Object.entries(PT).flatMap(([article, ids]) => ids.split(" ").map((id) => [id, article] as const))),
  en: new Map(EN.split(" ").map((id) => [id, "the"] as const)),
};

/** The article of a country's name in a sentence, or null when it takes none. */
export const articleOf = (id: string, locale: Locale): string | null => byCountry[locale].get(id) ?? null;
