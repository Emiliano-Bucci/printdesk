// Gli scenari della corsia Scrivania (contro-proposta).
import { ARCHIVE_24, PRINTS, PRINTS_NOW } from "./archive";
import { FOUND, PRINTER_SCENARIOS, ready } from "./printer";
import type { Scenario } from "./scenario";

/**
 * I documenti delle tavole della Scrivania con una fascia (T8): le 4 stampe di
 * PRINTS e le 20 scansioni più recenti di ARCHIVE_24, cioè «Documenti 24»
 * nella barra laterale e gli stessi recenti di "documenti-stampe"
 */
const DOCUMENTS = {
  archive: [...ARCHIVE_24.slice(0, 20), ...PRINTS.map((p) => p.entry)].sort((a, b) => b.createdAt - a.createdAt),
  prints: Object.fromEntries(PRINTS.map((p) => [p.entry.id, p.record])),
  now: PRINTS_NOW,
} satisfies Partial<Scenario>;

export const CP_SCRIVANIA_SCENARIOS = {
  /** Pronta, con i 24 documenti delle tavole: da qui la stampa che resta senza carta (cp/scrivania-cartafinita) */
  "documenti-stampe-24": { ...ready, ...DOCUMENTS },
  /**
   * La stampante non risponde (nessuna stampante in rete, come "non-risponde")
   * con i 24 documenti delle tavole: la Scrivania di cp/scrivania-nonrisponde
   */
  "non-risponde-documenti": { status: null, found: [], ...DOCUMENTS },
  /**
   * Il colore al 12% e il nero al 30% (come "inchiostro-basso") con i 24
   * documenti delle tavole: la Scrivania di cp/scrivania-inchiostro (T9)
   */
  "inchiostro-basso-documenti": { ...PRINTER_SCENARIOS["inchiostro-basso"], ...DOCUMENTS },
  /**
   * Non risponde al vecchio indirizzo e la ricerca la ritrova a 192.168.1.57,
   * l'indirizzo scritto nella tavola, con i 24 documenti delle tavole: la
   * Scrivania di cp/scrivania-nuovoindirizzo (T9)
   */
  "nuovo-indirizzo-documenti": { status: null, found: [{ ...FOUND, address: "192.168.1.57" }], ...DOCUMENTS },
} satisfies Record<string, Scenario>;
