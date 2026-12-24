// Gli scenari della corsia Ricerca (contro-proposta, T10): le due stampanti
// della tavola cp/ricerca e l'indirizzo a mano che non risponde della tavola
// cp/ricerca-nessuna.
import type { FoundPrinter } from "../../api";
import { FOUND, ready, status } from "./printer";
import type { Scenario } from "./scenario";

/** La seconda stampante della tavola cp/ricerca: solo stampa, senza scanner */
const BROTHER: FoundPrinter = {
  name: "Brother HL-L2350DW series",
  model: "Brother HL-L2350DW",
  hostname: "BRW000000000077.local.",
  address: "192.168.1.77",
  port: 631,
  path: "ipp/print",
  uuid: "urn:uuid:00000000-0000-1000-8000-000000000077",
  adminUrl: "http://192.168.1.77/",
  canScan: false,
};

export const CP_RICERCA_SCENARIOS = {
  /** La ricerca trova la OfficeJet e la Brother (tavola cp/ricerca) */
  "cp-ricerca-due": { ...ready, found: [FOUND, BROTHER], others: { [BROTHER.address]: { status: status({ name: BROTHER.name, model: BROTHER.model, uuid: BROTHER.uuid }) } } },
  /** Quattro stampanti: con la finestra più bassa l'indirizzo a mano si apre sotto il bordo (animazioni.spec.ts) */
  "ricerca-quattro": {
    ...ready,
    found: [FOUND, BROTHER, ...[78, 79].map((n) => ({ ...BROTHER, name: `Brother ${n}`, address: `192.168.1.${n}`, uuid: `${BROTHER.uuid}-${n}` }))],
  },
  /** Nessuna stampante in rete, e l'indirizzo scritto a mano non risponde (tavola cp/ricerca-nessuna) */
  "cp-ricerca-nessuna": { status: null, found: [] },
} satisfies Record<string, Scenario>;
