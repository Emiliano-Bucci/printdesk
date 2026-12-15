// Ricorda la stampante scelta e l'ultimo stato letto, tra un avvio e l'altro.
import type { PrinterStatus, PrinterTarget } from "../api";

export interface SavedPrinter {
  target: PrinterTarget;
  /** Nome da mostrare, per esempio "OfficeJet 3833" */
  label: string;
  /** Per ritrovarla se cambia indirizzo IP */
  uuid: string | null;
}

const PRINTER_KEY = "printdesk.printer";
const STATUS_KEY = "printdesk.lastStatus";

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
