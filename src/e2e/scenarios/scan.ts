// Lo scanner eSCL della stampante e gli scenari dell'alimentatore.
import type { Endpoint, ScannerCapabilities } from "../../api";
import { HOST, ready } from "./printer";
import type { Scenario } from "./scenario";

/** Lo scanner eSCL della stampante (find_scanner), sulla porta 8080 */
export const SCANNER: Endpoint = { host: HOST, port: 8080, path: "/eSCL" };

/** Capacità dello scanner vero: niente 150 dpi, 1200 solo dal vetro */
export const SCANNER_CAPABILITIES: ScannerCapabilities = {
  platen: { colorModes: ["Grayscale8", "RGB24"], resolutions: [75, 100, 200, 300, 600, 1200] },
  adf: { colorModes: ["Grayscale8", "RGB24"], resolutions: [75, 100, 200, 300, 600] },
};

export const SCAN_SCENARIOS = {
  "alimentatore-vuoto": { ...ready, adf: "empty" },
  /** Si inceppa dopo due pagine (FeederProblem::Jam in escl/stop.rs) */
  "alimentatore-inceppato": {
    ...ready,
    feederStop: { pages: 2, reason: "un foglio si è inceppato nell'alimentatore" },
  },
  /**
   * Pagine lente, 19 secondi l'una: con l'orologio della prova la stima della
   * pagina in corso è sempre la stessa (artboard 07-scansione-piu-pagine)
   */
  "scansione-pagine-lente": { ...ready, scanPageMs: 19_000 },
  /**
   * Quaranta fogli nell'alimentatore: una scansione riempie la colonna fino
   * a MAX_SAVED_PAGES, il massimo che save_pages salva (lotto 4, T7). Lo
   * spec accende `tempScanPdf`: le 40 pagine arrivano in un PDF solo
   */
  "alimentatore-40-fogli": { ...ready, feederSheets: 40 },
} satisfies Record<string, Scenario>;
