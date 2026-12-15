// Ricorda la stampante scelta e l'ultimo stato letto, tra un avvio e l'altro.
import type { Capabilities, PrinterStatus, PrinterTarget } from "../api";
import type { PrintSettings } from "./printOptions";

export interface SavedPrinter {
  target: PrinterTarget;
  /** Nome da mostrare, per esempio "OfficeJet 3833" */
  label: string;
  /** Per ritrovarla se cambia indirizzo IP */
  uuid: string | null;
}

const PRINTER_KEY = "printdesk.printer";
const STATUS_KEY = "printdesk.lastStatus";
const CAPABILITIES_KEY = "printdesk.capabilities";
const SETTINGS_KEY = "printdesk.printSettings";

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

/** Capacità lette l'ultima volta, per disegnare subito le opzioni all'avvio */
export function loadCapabilities(printerKey: string): Capabilities | null {
  const saved = read<{ key: string; caps: Capabilities }>(CAPABILITIES_KEY);
  return saved?.key === printerKey ? saved.caps : null;
}
export const saveCapabilities = (printerKey: string, caps: Capabilities) =>
  localStorage.setItem(CAPABILITIES_KEY, JSON.stringify({ key: printerKey, caps }));

export const loadPrintSettings = () => read<Partial<PrintSettings>>(SETTINGS_KEY);
export const savePrintSettings = (s: PrintSettings) => localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));

/** "HP OfficeJet 3830 series [670E03]" → "OfficeJet 3830 series" */
export function shortLabel(name: string | null | undefined): string {
  if (!name) return "Stampante";
  return name.replace(/^HP\s+/i, "").replace(/\s*\[[^\]]*\]\s*$/, "").trim() || name;
}

/** "urn:uuid:1c85…" e "1c85…" sono la stessa stampante */
export const normalizeUuid = (u: string | null | undefined) =>
  u ? u.toLowerCase().replace(/^urn:uuid:/, "") : null;
