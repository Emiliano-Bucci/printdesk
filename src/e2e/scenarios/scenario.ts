// Come si presenta la stampante in una prova: il tipo di ogni scenario.
import type {
  AdfKind,
  ArchiveEntry,
  BorderlessMedia,
  Capabilities,
  CommandError,
  FoundPrinter,
  PrinterDetails,
  PrinterStatus,
  ScannerCapabilities,
} from "../../api";

/** Un'altra stampante in rete: quello che non dice è come nello scenario */
export type OtherPrinter = Pick<Scenario, "status"> & Partial<Pick<Scenario, "statusError" | "capabilities" | "scannerError" | "details">>;

export interface Scenario {
  /**
   * Le altre stampanti, per indirizzo: rispondono per sé (stato, carta,
   * scanner, dettagli). Un indirizzo che non c'è risponde come lo scenario
   */
  others?: Record<string, OtherPrinter>;
  /** Stato della stampante; null = non risponde */
  status: PrinterStatus | null;
  /** Con status null, l'errore che arriva al posto dello stato (di solito "unreachable") */
  statusError?: CommandError;
  /** Stampanti trovate in rete */
  found: FoundPrinter[];
  /** Print-Job rifiutato con questo errore */
  rejectPrint?: { kind: "rejected" | "busy"; message: string };
  /** Stato dell'alimentatore (scanner_status); senza, ci sono fogli */
  adf?: AdfKind;
  /** Cosa sa fare lo scanner (scanner_capabilities), se diverso da SCANNER_CAPABILITIES */
  scannerCapabilities?: ScannerCapabilities;
  /** Lo scanner non risponde, con la stampante che va (find_scanner, scanner_capabilities e le scansioni) */
  scannerError?: CommandError;
  /** Fogli nell'alimentatore: le pagine di una scansione da lì (di solito 3) */
  feederSheets?: number;
  /**
   * L'alimentatore si ferma dopo `pages` pagine: la scansione si salva lo
   * stesso, incompleta. `reason` è il frammento già tradotto di escl/stop.rs.
   */
  feederStop?: { pages: number; reason: string };
  /**
   * Quanto dura ogni pagina della scansione, in ms, dall'avanzamento
   * `scanning` al suo `pageReceived` (di solito SCAN_MS.page del finto
   * backend, 350): per la stima della pagina in corso (lotto 4, T5)
   */
  scanPageMs?: number;
  /** Scansioni e stampe già nell'archivio all'avvio (dalla più recente) */
  archive?: ArchiveEntry[];
  /**
   * Per le stampe di `archive`, per id, il contenuto di impostazioni.json
   * (quello che print_settings restituisce, come testo)
   */
  prints?: Record<string, object>;
  /** L'ora fissa delle prove con questo scenario (openSection); senza, SCAN_NOW */
  now?: number;
  /**
   * Il primo stato dice il risparmio energetico ancora da leggere (null), come
   * all'avvio dell'app vera: LEDM si legge a parte e arriva al giro dopo
   */
  powerSaveUnreadFirst?: boolean;
  /** Cosa sa fare la stampante, se diverso da CAPABILITIES */
  capabilities?: Capabilities;
  /** Le carte senza bordi (printer_borderless); senza, nessuna */
  borderless?: BorderlessMedia[];
  /** printer_borderless fallisce con questo errore */
  borderlessError?: CommandError;
  /** Dettagli e manutenzione (printer_details); senza, quelli di maintenance.ts */
  details?: PrinterDetails;
  /** run_maintenance risponde con questo errore; senza, il comando parte */
  maintenanceError?: CommandError;
  /** prune_prints risponde con questo errore e non toglie niente (lotto 5, T2) */
  pruneError?: CommandError;
  /** archive_usage risponde con questo errore (lotto 5, T2) */
  usageError?: CommandError;
  /** prune_prints resta in sospeso finché `window.__e2e.pruneHeld` non torna false (lotto 5, T2) */
  pruneHeld?: boolean;
}
