// Gli scenari della corsia Stampante (contro-proposta, T20): la stampante come
// la disegnano le tavole cp/stampante*.html. Nero all'80%, colore al 12%, i
// dettagli e la manutenzione di DETAILS e i 24 documenti di ARCHIVE_24
// («Documenti 24» nella barra laterale delle tavole).
import type { PrinterStatus } from "../../api";
import { ARCHIVE_24 } from "./archive";
import { DETAILS } from "./maintenance";
import { FOUND, status } from "./printer";
import type { Scenario } from "./scenario";

/** Le cartucce delle tavole: nero all'80%, colore al 12% (sotto la linea del 20%) */
const INKS_BOARD: PrinterStatus["markers"] = [
  { name: "tri-color ink", kind: "color", colors: ["#00FFFF", "#FF00FF", "#FFFF00"], level: 12, lowLevel: 1 },
  { name: "black ink", kind: "black", colors: ["#000000"], level: 80, lowLevel: 1 },
];

const board: Scenario = { status: status({ markers: INKS_BOARD }), found: [FOUND], details: DETAILS, archive: ARCHIVE_24 };

export const CP_STAMPANTE_SCENARIOS = {
  /** cp/stampante.html e cp/stampante-dettagli.html: pronta, con il colore al 12% */
  "stampante-colore-basso": board,
  /** cp/stampante-riposo.html: la stessa stampante in risparmio energetico */
  "stampante-a-riposo": { ...board, status: status({ markers: INKS_BOARD, powerSave: true }) },
  /**
   * cp/stampante-nonrisponde.html: non risponde e non si trova in rete; si
   * apre con l'ultimo stato salvato di "stampante-colore-basso" e il dettaglio
   * tecnico della tavola
   */
  "stampante-non-risponde": {
    ...board,
    status: null,
    statusError: { kind: "unreachable", message: "connessione rifiutata da 192.168.1.42:8080" },
    found: [],
  },
} satisfies Record<string, Scenario>;
