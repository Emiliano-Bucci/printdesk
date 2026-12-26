// Ricorda le stampanti, quale si usa e cosa si sa di ognuna, tra un avvio e l'altro.
import {
  isLinkLocalHost,
  sameEndpoint,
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
  /** Il nome dato da chi usa l'app ("Casa"); senza, si mostra `label` */
  name?: string;
}

/** La stampante in uso: la stessa chiave delle versioni con una stampante sola */
const PRINTER_KEY = "printdesk.printer";
/** Tutte quelle conosciute, quella in uso compresa */
const PRINTERS_KEY = "printdesk.printers";
/** Lo stato, lo scanner e le capacità dell'unica stampante di prima (vedi migrate) */
const OLD_STATUS_KEY = "printdesk.lastStatus";
const OLD_SCANNER_KEY = "printdesk.scanner";
const OLD_CAPABILITIES_KEY = "printdesk.capabilities";
/** Quelli di ogni stampante, per printerKey */
const STATUS_KEY = "printdesk.statuses";
const SCANNER_KEY = "printdesk.scanners";
const CAPABILITIES_KEY = "printdesk.capabilitiesByPrinter";
const CARTRIDGES_KEY = "printdesk.cartridges";
const SCAN_PREFS_KEY = "printdesk.scanPrefs";
const SETTINGS_KEY = "printdesk.printSettings";
const DUPLEX_KEY = "printdesk.duplex";
const COPY_PREVIEW_KEY = "printdesk.copyPreview";
const KEEP_PRINTS_KEY = "printdesk.keepPrints";
/** La legge anche public/tema.js, prima del primo disegno */
const THEME_KEY = "printdesk.theme";
/** Quello che si ricorda di ogni stampante: se ne va con lei */
const MEMORY_KEYS = [STATUS_KEY, SCANNER_KEY, CAPABILITIES_KEY, DUPLEX_KEY, CARTRIDGES_KEY];

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** Una tabella per stampante. Rovinata, o di un'altra forma, vale vuota */
function readMap<T>(storageKey: string): Record<string, T> {
  const all = read<unknown>(storageKey);
  return all && typeof all === "object" && !Array.isArray(all) ? (all as Record<string, T>) : {};
}
/** Solo le chiavi salvate davvero: "constructor" o "__proto__" non sono
 *  stampanti (Object.hasOwn non è in lib ES2020 del tsconfig) */
function readFor<T>(storageKey: string, key: string): T | null {
  const all = readMap<T>(storageKey);
  return Object.prototype.hasOwnProperty.call(all, key) ? (all[key] ?? null) : null;
}
const writeFor = <T>(storageKey: string, key: string, value: T) =>
  localStorage.setItem(storageKey, JSON.stringify({ ...readMap<T>(storageKey), [key]: value }));

/**
 * La stampante, per tutto quello che si ricorda di lei: l'uuid, o l'indirizzo
 * se non lo dichiara. Con un'altra stampante gli hook ripartono da zero, con
 * un indirizzo nuovo della stessa no.
 */
export const printerKey = (p: SavedPrinter) => p.uuid ?? p.target.host;

/** "OfficeJet 3830 series" → "OfficeJet 3830" */
export const printerModel = (p: SavedPrinter) => p.label.replace(/\s+series$/i, "") || p.label;
/** Quanto può essere lungo il nome dato a una stampante */
export const PRINTER_NAME_MAX = 60;
/** Come si chiama nell'app: il nome che le si è dato, se no il modello */
export const printerName = (p: SavedPrinter) => p.name ?? printerModel(p);

/**
 * Una stampante salvata, in una forma sola: anche quella di una versione che
 * teneva "urn:uuid:…". Una salvata con un fe80:: o con la zona ("%en0") non si
 * raggiunge più (Rust la rifiuta): si dimentica, e la ricerca la ritrova con
 * il nome .local.
 */
function validPrinter(raw: unknown): SavedPrinter | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Partial<SavedPrinter>;
  if (typeof p.target?.host !== "string" || isLinkLocalHost(p.target.host)) return null;
  const { name, ...rest } = p;
  const clean = {
    ...rest,
    target: p.target,
    label: typeof p.label === "string" && p.label ? p.label : "Stampante",
    uuid: typeof p.uuid === "string" ? normalizeUuid(p.uuid) : null,
  };
  return typeof name === "string" && name.trim() ? { ...clean, name: name.trim() } : clean;
}

/** Quella in uso; null al primo avvio */
export function loadPrinter(): SavedPrinter | null {
  const raw = read<unknown>(PRINTER_KEY);
  const p = validPrinter(raw);
  if (raw && !p) localStorage.removeItem(PRINTER_KEY);
  return p;
}

/** Tutte, nell'ordine in cui sono state aggiunte; quella in uso c'è sempre */
export function loadPrinters(): SavedPrinter[] {
  const raw = read<unknown>(PRINTERS_KEY);
  const known = new Map<string, SavedPrinter>();
  for (const p of (Array.isArray(raw) ? raw : []).map(validPrinter)) if (p && !known.has(printerKey(p))) known.set(printerKey(p), p);
  const active = loadPrinter();
  if (active && !known.has(printerKey(active))) known.set(printerKey(active), active);
  return [...known.values()];
}
const savePrinters = (all: readonly SavedPrinter[]) => localStorage.setItem(PRINTERS_KEY, JSON.stringify(all));

/**
 * La prima volta con più stampanti: quella di prima entra nell'elenco, con lo
 * stato, lo scanner e le capacità che erano di lei sola.
 */
export function migratePrinters() {
  if (localStorage.getItem(PRINTERS_KEY) !== null) return;
  const active = loadPrinter();
  if (active) {
    const key = printerKey(active);
    const status = read<PrinterStatus>(OLD_STATUS_KEY);
    if (status) writeFor(STATUS_KEY, key, status);
    const scanner = read<Partial<SavedScanner>>(OLD_SCANNER_KEY);
    if (scanner) writeFor(SCANNER_KEY, key, scanner);
    const caps = read<{ key: string; caps: Capabilities }>(OLD_CAPABILITIES_KEY);
    if (caps?.key === key) writeFor(CAPABILITIES_KEY, key, caps.caps);
  }
  // L'elenco dice che è già fatto: si scrive dopo i ricordi, così un'interruzione li ritrova
  savePrinters(active ? [active] : []);
  for (const old of [OLD_STATUS_KEY, OLD_SCANNER_KEY, OLD_CAPABILITIES_KEY]) localStorage.removeItem(old);
}

/**
 * Aggiunge una stampante, o aggiorna quella che c'è già (stesso uuid, o stesso
 * indirizzo se allora non lo dichiarava), che tiene il nome scelto e quello
 * che si sa di lei. Restituisce com'è salvata.
 */
export function addPrinter(found: SavedPrinter): SavedPrinter {
  const uuid = normalizeUuid(found.uuid);
  const all = loadPrinters();
  let i = all.findIndex((q) => printerKey(q) === (uuid ?? found.target.host));
  // Una delle due volte l'uuid non c'era: la riconoscono indirizzo e modello
  if (i < 0) i = all.findIndex((q) => (q.uuid === null || uuid === null) && q.label === found.label && sameEndpoint(q.target, found.target));
  const before = i < 0 ? null : all[i];
  const p = { ...found, uuid: uuid ?? before?.uuid ?? null };
  const key = printerKey(p);
  const saved = before?.name && !p.name ? { ...p, name: before.name } : p;
  if (before) {
    const active = loadPrinter();
    // Era quella in uso: resta la stessa, con l'indirizzo e l'uuid di adesso
    if (active && printerKey(active) === printerKey(before)) localStorage.setItem(PRINTER_KEY, JSON.stringify(saved));
    if (printerKey(before) !== key) moveMemory(printerKey(before), key);
    all[i] = saved;
  } else all.push(saved);
  savePrinters(all);
  return saved;
}

/** Quella in uso da qui in poi, aggiunta all'elenco se non c'è */
export function savePrinter(p: SavedPrinter): SavedPrinter {
  const saved = addPrinter(p);
  localStorage.setItem(PRINTER_KEY, JSON.stringify(saved));
  return saved;
}

/** Il nome dato a una stampante; vuoto, si torna al modello */
export function renamePrinter(key: string, name: string) {
  const renamed = (p: SavedPrinter): SavedPrinter => {
    const { name: _, ...rest } = p;
    return name.trim() ? { ...rest, name: name.trim() } : rest;
  };
  savePrinters(loadPrinters().map((p) => (printerKey(p) === key ? renamed(p) : p)));
  const active = loadPrinter();
  if (active && printerKey(active) === key) localStorage.setItem(PRINTER_KEY, JSON.stringify(renamed(active)));
}

/** La toglie, con tutto quello che si ricorda di lei. Se era in uso, non ce n'è più una in uso */
export function forgetPrinter(key: string) {
  const rest = loadPrinters().filter((p) => printerKey(p) !== key);
  const active = loadPrinter();
  if (active && printerKey(active) === key) localStorage.removeItem(PRINTER_KEY);
  savePrinters(rest);
  for (const memory of MEMORY_KEYS) {
    const { [key]: _, ...others } = readMap<unknown>(memory);
    localStorage.setItem(memory, JSON.stringify(others));
  }
}

/** Quello che si sapeva con l'indirizzo passa all'uuid, appena la stampante lo dichiara */
function moveMemory(from: string, to: string) {
  for (const memory of MEMORY_KEYS) {
    const known = readFor<unknown>(memory, from);
    if (known === null) continue;
    const { [from]: _, ...others } = readMap<unknown>(memory);
    localStorage.setItem(memory, JSON.stringify({ [to]: known, ...others }));
  }
}

/** Uno stato salvato prima del risparmio energetico non lo dice: ancora da leggere */
export function loadLastStatus(key: string): PrinterStatus | null {
  const s = readFor<PrinterStatus>(STATUS_KEY, key);
  return s && typeof s === "object" ? { ...s, powerSave: s.powerSave ?? null } : null;
}
export const saveLastStatus = (key: string, s: PrinterStatus) => writeFor(STATUS_KEY, key, s);

/** Capacità lette l'ultima volta, per disegnare subito le opzioni all'avvio */
export const loadCapabilities = (key: string) => readFor<Capabilities>(CAPABILITIES_KEY, key);
export const saveCapabilities = (key: string, caps: Capabilities) => writeFor(CAPABILITIES_KEY, key, caps);

/** Il numero delle cartucce («302»), per colore; vuoto se la stampante non lo dice */
export type CartridgeNumbers = Partial<Record<"black" | "color", string | null>>;
export function loadCartridges(key: string): CartridgeNumbers | null {
  const c = readFor<CartridgeNumbers>(CARTRIDGES_KEY, key);
  return c && typeof c === "object" ? c : null;
}
export const saveCartridges = (key: string, numbers: CartridgeNumbers) => writeFor(CARTRIDGES_KEY, key, numbers);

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
  const d = readFor<Partial<DuplexSetup>>(DUPLEX_KEY, printerKey(printer));
  if (!d || typeof d !== "object") return DUPLEX_GUESS;
  return { reverse: d.reverse === true, upsideDown: d.upsideDown === true, checked: d.checked === true };
}
export const saveDuplex = (printer: SavedPrinter, d: DuplexSetup) => writeFor(DUPLEX_KEY, printerKey(printer), d);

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
export function loadScanner(printer: SavedPrinter): SavedScanner | null {
  const saved = readFor<Partial<SavedScanner>>(SCANNER_KEY, printerKey(printer));
  return saved?.target?.host === printer.target.host && saved.caps ? { target: saved.target, caps: saved.caps } : null;
}
export const saveScanner = (printer: SavedPrinter, s: SavedScanner) => writeFor(SCANNER_KEY, printerKey(printer), s);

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
