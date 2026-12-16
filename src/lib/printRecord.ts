// Il record di una stampa archiviata: quello che finisce in
// impostazioni.json (archive_print) e che la ristampa rilegge
// (print_settings). Solo le scelte dell'utente: niente file né capacità
// della stampante, che alla ristampa si rileggono.
import type { Quality } from "../api";
import { FITS, type Fit } from "./pages";
import type { PrintSettings } from "./printOptions";
import type { Duplex } from "./printRun";
import type { PrintRequest } from "./usePrintRun";

export const PRINT_RECORD_VERSION = 1;

export interface PrintRecord {
  version: typeof PRINT_RECORD_VERSION;
  settings: PrintSettings;
  /** Pagine del documento */
  pages: number;
  /** Le pagine stampate, nell'ordine scelto */
  order: number[];
  fit: Fit;
  /** Quarti di giro per pagina, con le chiavi di testo come le scrive JSON */
  turns: Record<string, number>;
  /** Fronte/retro guidato: come si sono rimessi i fogli; null senza */
  duplex: Duplex | null;
}

export function toPrintRecord({ settings, pages, order, fit, turns, duplex }: PrintRequest): PrintRecord {
  return {
    version: PRINT_RECORD_VERSION,
    settings: { ...settings },
    pages,
    order: [...order],
    fit: fit ?? "fit",
    turns: Object.fromEntries(Object.entries(turns ?? {}).map(([page, n]) => [String(page), n])),
    duplex: duplex ? { reverse: duplex.reverse, upsideDown: duplex.upsideDown } : null,
  };
}

const QUALITIES: readonly Quality[] = ["draft", "normal", "high"];

type Fields = Record<string, unknown>;

const isObject = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1;
const isTurn = (v: unknown): v is number => Number.isInteger(v);

function isSettings(v: unknown): v is PrintSettings {
  return (
    isObject(v) &&
    typeof v.media === "string" &&
    typeof v.mediaType === "string" &&
    QUALITIES.includes(v.quality as Quality) &&
    typeof v.color === "boolean" &&
    isCount(v.copies) &&
    typeof v.borderless === "boolean" &&
    typeof v.duplex === "boolean"
  );
}

const isOrder = (v: unknown): v is number[] => Array.isArray(v) && v.every(isCount);
const isFit = (v: unknown): v is Fit => FITS.includes(v as Fit);
const isTurns = (v: unknown): v is Record<string, number> =>
  isObject(v) && Object.entries(v).every(([page, n]) => isCount(Number(page)) && isTurn(n));
const isDuplex = (v: unknown): v is Duplex | null =>
  v === null || (isObject(v) && typeof v.reverse === "boolean" && typeof v.upsideDown === "boolean");

/**
 * Rilegge il testo di impostazioni.json. Un campo mancante o di tipo
 * sbagliato resta fuori (anche `version`, per un record di un'altra
 * versione): chi lo usa ripiega sui valori di oggi. null se non è JSON.
 * Non lancia eccezioni.
 */
export function parsePrintRecord(text: string): Partial<PrintRecord> | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(raw)) return {};
  const record: Partial<PrintRecord> = {};
  if (raw.version === PRINT_RECORD_VERSION) record.version = PRINT_RECORD_VERSION;
  if (isSettings(raw.settings)) {
    const { media, mediaType, quality, color, copies, borderless, duplex } = raw.settings;
    record.settings = { media, mediaType, quality, color, copies, borderless, duplex };
  }
  if (isCount(raw.pages)) record.pages = raw.pages;
  if (isOrder(raw.order)) record.order = [...raw.order];
  if (isFit(raw.fit)) record.fit = raw.fit;
  if (isTurns(raw.turns)) record.turns = { ...raw.turns };
  if (isDuplex(raw.duplex)) record.duplex = raw.duplex && { reverse: raw.duplex.reverse, upsideDown: raw.duplex.upsideDown };
  return record;
}
