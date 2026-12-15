// Ricorda la stampante scelta e l'ultimo stato letto, tra un avvio e l'altro.
import type { Endpoint, PrinterStatus, PrinterTarget, SaveFormat, ScannerCapabilities, ScanSettings } from "../api";

export interface SavedPrinter {
  target: PrinterTarget;
  /** Nome da mostrare, per esempio "OfficeJet 3833" */
  label: string;
  /** Per ritrovarla se cambia indirizzo IP */
  uuid: string | null;
}

const PRINTER_KEY = "printdesk.printer";
const STATUS_KEY = "printdesk.lastStatus";
const SCANNER_KEY = "printdesk.scanner";
const SCAN_PREFS_KEY = "printdesk.scanPrefs";

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export const loadPrinter = () => read<SavedPrinter>(PRINTER_KEY);
export const savePrinter = (p: SavedPrinter) => localStorage.setItem(PRINTER_KEY, JSON.stringify(p));

export const loadLastStatus = () => read<PrinterStatus>(STATUS_KEY);
export const saveLastStatus = (s: PrinterStatus) => localStorage.setItem(STATUS_KEY, JSON.stringify(s));
export const clearLastStatus = () => localStorage.removeItem(STATUS_KEY);

/** "HP OfficeJet 3830 series [670E03]" → "OfficeJet 3830 series" */
export function shortLabel(name: string | null | undefined): string {
  if (!name) return "Stampante";
  return name.replace(/^HP\s+/i, "").replace(/\s*\[[^\]]*\]\s*$/, "").trim() || name;
}

/** "urn:uuid:1c85…" e "1c85…" sono la stessa stampante */
export const normalizeUuid = (u: string | null | undefined) =>
  u ? u.toLowerCase().replace(/^urn:uuid:/, "") : null;

/** Lo scanner trovato e le sue capacità: all'avvio la schermata Scansione
 *  si disegna subito con le scelte giuste, senza aspettare la rete. */
export interface SavedScanner {
  target: Endpoint;
  caps: ScannerCapabilities;
}

/** Lo scanner ricordato, solo se sta ancora all'indirizzo della stampante:
 *  se lei ha cambiato IP, quello vecchio non vale più e si cerca di nuovo.
 *  Scarta anche quello salvato da una versione precedente (senza `target`). */
export function loadScanner(printerHost: string): SavedScanner | null {
  const saved = read<Partial<SavedScanner>>(SCANNER_KEY);
  return saved?.target?.host === printerHost && saved.caps ? { target: saved.target, caps: saved.caps } : null;
}
export const saveScanner = (s: SavedScanner) => localStorage.setItem(SCANNER_KEY, JSON.stringify(s));

/** Le ultime scelte della schermata Scansione */
export interface ScanPrefs {
  settings: ScanSettings;
  format: SaveFormat;
}
export const loadScanPrefs = () => read<ScanPrefs>(SCAN_PREFS_KEY);
export const saveScanPrefs = (p: ScanPrefs) => localStorage.setItem(SCAN_PREFS_KEY, JSON.stringify(p));
