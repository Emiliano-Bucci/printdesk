// Ricorda la stampante scelta e l'ultimo stato letto, tra un avvio e l'altro.
import {
  isLinkLocalHost,
  type Capabilities,
  type Endpoint,
  type PrinterStatus,
  type ScannerCapabilities,
  type ScanSettings,
} from "../api";
import type { PrintSettings } from "./printOptions";
import type { Duplex } from "./printRun";

export interface SavedPrinter {
  target: Endpoint;
  /** Nome da mostrare, per esempio "OfficeJet 3833" */
  label: string;
  /** Per ritrovarla se cambia indirizzo IP. Già normalizzato (normalizeUuid):
   *  si confronta così com'è */
  uuid: string | null;
}

const PRINTER_KEY = "printdesk.printer";
const STATUS_KEY = "printdesk.lastStatus";
const SCANNER_KEY = "printdesk.scanner";
const SCAN_PREFS_KEY = "printdesk.scanPrefs";
const CAPABILITIES_KEY = "printdesk.capabilities";
const SETTINGS_KEY = "printdesk.printSettings";
const DUPLEX_KEY = "printdesk.duplex";
const COPY_PREVIEW_KEY = "printdesk.copyPreview";
const KEEP_PRINTS_KEY = "printdesk.keepPrints";
/** La legge anche public/tema.js, prima del primo disegno */
const THEME_KEY = "printdesk.theme";

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/**
 * La stampante, per tutto quello che si ricorda di lei: l'uuid, o l'indirizzo
 * se non lo dichiara. La stessa chiave rimonta le sezioni in App.tsx: con
 * un'altra stampante si riparte da zero, con un indirizzo nuovo no.
 */
export const printerKey = (p: SavedPrinter) => p.uuid ?? p.target.host;

/**
 * Anche quella salvata da una versione che teneva "urn:uuid:…". Una salvata
 * con un fe80:: o con la zona ("%en0") non si raggiunge più (Rust la
 * rifiuta): si dimentica, e l'app riparte dalla ricerca, che la trova con il
 * nome .local.
 */
export function loadPrinter(): SavedPrinter | null {
  const p = read<SavedPrinter>(PRINTER_KEY);
  if (!p) return null;
  if (typeof p.target?.host !== "string" || isLinkLocalHost(p.target.host)) {
    localStorage.removeItem(PRINTER_KEY);
    return null;
  }
  return { ...p, uuid: normalizeUuid(p.uuid) };
}
export const savePrinter = (p: SavedPrinter) => localStorage.setItem(PRINTER_KEY, JSON.stringify(p));

/** Uno stato salvato prima del risparmio energetico non lo dice: ancora da leggere */
export function loadLastStatus(): PrinterStatus | null {
  const s = read<PrinterStatus>(STATUS_KEY);
  return s && { ...s, powerSave: s.powerSave ?? null };
}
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

/** Come rimettere i fogli per il fronte/retro, per stampante */
export interface DuplexSetup extends Duplex {
  /** Confermato con il foglio di prova; altrimenti è la stima di partenza */
  checked: boolean;
}

/** La stima di partenza, prima del foglio di prova (vedi docs, tappa 3) */
export const DUPLEX_GUESS: DuplexSetup = { reverse: false, upsideDown: false, checked: false };

/** Il fronte/retro di questa stampante (uuid, o indirizzo se non lo dichiara) */
export function loadDuplex(printer: SavedPrinter): DuplexSetup {
  const all = duplexSetups();
  const key = printerKey(printer);
  // Solo le chiavi salvate davvero: "constructor" o "__proto__" non sono
  // stampanti (Object.hasOwn non è in lib ES2020 del tsconfig)
  const d = Object.prototype.hasOwnProperty.call(all, key) ? all[key] : undefined;
  if (!d || typeof d !== "object") return DUPLEX_GUESS;
  return { reverse: d.reverse === true, upsideDown: d.upsideDown === true, checked: d.checked === true };
}
export const saveDuplex = (printer: SavedPrinter, d: DuplexSetup) =>
  localStorage.setItem(DUPLEX_KEY, JSON.stringify({ ...duplexSetups(), [printerKey(printer)]: d }));

function duplexSetups(): Record<string, Partial<DuplexSetup>> {
  const all = read<unknown>(DUPLEX_KEY);
  return all && typeof all === "object" && !Array.isArray(all) ? (all as Record<string, Partial<DuplexSetup>>) : {};
}

/** "HP OfficeJet 3830 series [000001]" → "OfficeJet 3830 series" */
export function shortLabel(name: string | null | undefined): string {
  if (!name) return "Stampante";
  return name.replace(/^HP\s+/i, "").replace(/\s*\[[^\]]*\]\s*$/, "").trim() || name;
}

/** "urn:uuid:1c85…" e "1c85…" sono la stessa stampante */
export const normalizeUuid = (u: string | null | undefined) =>
  u?.trim() ? u.trim().toLowerCase().replace(/^urn:uuid:/, "") : null;

/** Lo scanner trovato e le sue capacità: all'avvio il pannello della scansione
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

/** Le ultime scelte della scansione (da dove, colore, qualità) */
export interface ScanPrefs {
  settings: ScanSettings;
}
export const loadScanPrefs = () => read<ScanPrefs>(SCAN_PREFS_KEY);
export const saveScanPrefs = (p: ScanPrefs) => localStorage.setItem(SCAN_PREFS_KEY, JSON.stringify(p));

/** "Fammela vedere prima" del foglio Fotocopia: spento se non c'è niente di salvato */
export const loadCopyPreview = () => read<unknown>(COPY_PREVIEW_KEY) === true;
export const saveCopyPreview = (on: boolean) => localStorage.setItem(COPY_PREVIEW_KEY, JSON.stringify(on));

/** I giorni di `Tieni le stampe per…`; null è «Sempre» */
export type KeepPrints = 30 | 90 | null;

/** Solo 30 o 90 salvati valgono: qualunque altra cosa è «Sempre» */
export function loadKeepPrints(): KeepPrints {
  const days = read<unknown>(KEEP_PRINTS_KEY);
  return days === 30 || days === 90 ? days : null;
}
/** «Sempre» (null) toglie la scelta salvata */
export const saveKeepPrints = (days: KeepPrints) =>
  days === null ? localStorage.removeItem(KEEP_PRINTS_KEY) : localStorage.setItem(KEEP_PRINTS_KEY, JSON.stringify(days));

/** Il tema dell'app: «system» segue il Mac */
export type ThemeChoice = "light" | "dark" | "system";

/** Senza una scelta, o con una sconosciuta, si segue il Mac */
export function loadThemeChoice(): ThemeChoice {
  const choice = read<unknown>(THEME_KEY);
  return choice === "light" || choice === "dark" ? choice : "system";
}
/** «Sistema» toglie la scelta salvata */
export const saveThemeChoice = (choice: ThemeChoice) =>
  choice === "system" ? localStorage.removeItem(THEME_KEY) : localStorage.setItem(THEME_KEY, JSON.stringify(choice));
