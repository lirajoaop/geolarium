/**
 * Hand corrections to the rarity table: one band rarer (1) or commoner (-1)
 * wherever the country is an answer, never more than one band.
 */
export const RARITY_CORRECTIONS: Record<string, { shift: 1 | -1; reason: string }> = {
  BFA: { shift: 1, reason: "Read about more than Senegal, Kenya or Ghana, which come to mind sooner." },
  PAN: { shift: -1, reason: "Came out rarer than Honduras and Nicaragua, though the canal makes it better known." },
  QAT: { shift: -1, reason: "Better known than its readers and population suggest since the 2022 World Cup." },
  VAT: { shift: -1, reason: "Widely known: last place in population alone pulls it down." },
  MCO: { shift: -1, reason: "Widely known: its tiny population alone pulls it down." },
};
