// Scenari del finto backend: come si presenta la stampante in ogni prova.
// Valori ricalcati sulla HP OfficeJet 3833 vera (ipptool, 2026-12-15).
import type {
  AdfKind,
  ArchiveEntry,
  BorderlessMedia,
  Capabilities,
  CommandError,
  Endpoint,
  FoundPrinter,
  PrinterStatus,
  Reason,
  ScannerCapabilities,
} from "../api";

export const HOST = "192.168.1.20";

export const FOUND: FoundPrinter = {
  name: "HP OfficeJet 3830 series [000001]",
  model: "HP OfficeJet 3830 series",
  hostname: "HP000000000001.local.",
  address: HOST,
  port: 631,
  path: "ipp/print",
  uuid: "urn:uuid:00000000-0000-1000-8000-000000000001",
  adminUrl: `http://${HOST}/`,
  canScan: true,
};

export const CAPABILITIES: Capabilities = {
  jpeg: true,
  media: [
    { keyword: "na_executive_7.25x10.5in", widthHmm: 18415, heightHmm: 26670 },
    { keyword: "na_letter_8.5x11in", widthHmm: 21590, heightHmm: 27940 },
    { keyword: "iso_a5_148x210mm", widthHmm: 14800, heightHmm: 21000 },
    { keyword: "iso_a4_210x297mm", widthHmm: 21000, heightHmm: 29700 },
    { keyword: "om_small-photo_100x150mm", widthHmm: 10000, heightHmm: 15000 },
    { keyword: "iso_dl_110x220mm", widthHmm: 11000, heightHmm: 22000 },
  ],
  defaultMedia: "iso_a4_210x297mm",
  mediaTypes: ["stationery", "photographic-glossy", "com.hp.specialty-glossy", "com.hp.specialty-matte"],
  defaultMediaType: "stationery",
  qualities: ["draft", "normal", "high"],
  defaultQuality: "normal",
  color: true,
  monochrome: true,
};

/** Lo scanner eSCL della stampante (find_scanner), sulla porta 8080 */
export const SCANNER: Endpoint = { host: HOST, port: 8080, path: "/eSCL" };

/** Capacità dello scanner vero: niente 150 dpi, 1200 solo dal vetro */
export const SCANNER_CAPABILITIES: ScannerCapabilities = {
  platen: { colorModes: ["Grayscale8", "RGB24"], resolutions: [75, 100, 200, 300, 600, 1200] },
  adf: { colorModes: ["Grayscale8", "RGB24"], resolutions: [75, 100, 200, 300, 600] },
};

const INKS_OK: PrinterStatus["markers"] = [
  { name: "tri-color ink", kind: "color", colors: ["#00FFFF", "#FF00FF", "#FFFF00"], level: 70, lowLevel: 1 },
  { name: "black ink", kind: "black", colors: ["#000000"], level: 80, lowLevel: 1 },
];

const INKS_LOW: PrinterStatus["markers"] = [
  { name: "tri-color ink", kind: "color", colors: ["#00FFFF", "#FF00FF", "#FFFF00"], level: 12, lowLevel: 1 },
  { name: "black ink", kind: "black", colors: ["#000000"], level: 30, lowLevel: 1 },
];

function status(patch: Partial<PrinterStatus> = {}): PrinterStatus {
  return {
    state: "idle",
    reasons: [],
    message: null,
    markers: INKS_OK,
    mediaReady: [],
    // printer.rs lo trasforma già in un nome leggibile
    defaultMedia: "A4",
    name: FOUND.name,
    model: FOUND.model,
    moreInfoUrl: null,
    uuid: FOUND.uuid,
    uri: `ipp://${HOST}:631/ipp/print`,
    powerSave: false,
    checkedAt: 0,
    ...patch,
  };
}

const reason = (keyword: string, severity: Reason["severity"]): Reason => ({ keyword, severity });

export interface Scenario {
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
  /** Fogli nell'alimentatore: le pagine di una scansione da lì (di solito 3) */
  feederSheets?: number;
  /**
   * L'alimentatore si ferma dopo `pages` pagine: la scansione si salva lo
   * stesso, incompleta. `reason` è il frammento già tradotto di escl/stop.rs.
   */
  feederStop?: { pages: number; reason: string };
  /** Scansioni già nell'archivio all'avvio (dalla più recente) */
  archive?: ArchiveEntry[];
  /**
   * Il primo stato dice il risparmio energetico ancora da leggere (null), come
   * all'avvio dell'app vera: LEDM si legge a parte e arriva al giro dopo
   */
  powerSaveUnreadFirst?: boolean;
  /** Cosa sa fare la stampante, se diverso da CAPABILITIES */
  capabilities?: Capabilities;
  /** Le carte senza bordi (printer_borderless); senza, nessuna */
  borderless?: BorderlessMedia[];
}

const ready: Scenario = { status: status(), found: [FOUND] };

/** 15 dicembre 2026, ora di Roma: l'ora fissa delle prove di Scansione e Archivio */
export const SCAN_NOW = Date.parse("2026-12-15T10:12:00+01:00");
const HOUR = 3_600_000;

/** Tre scansioni come le salva archive.rs: un PDF di oggi, due JPG di ieri, un PDF vecchio */
export const ARCHIVE: ArchiveEntry[] = [
  {
    id: `${SCAN_NOW - HOUR}-3`,
    name: "Bolletta luce",
    files: ["Bolletta luce.pdf"],
    format: "pdf",
    pages: 2,
    resolution: 300,
    color: "color",
    createdAt: SCAN_NOW - HOUR,
    bytes: 842_000,
  },
  {
    id: `${SCAN_NOW - 17 * HOUR}-2`,
    name: "Ricetta nonna",
    files: ["Ricetta nonna – 1.jpg", "Ricetta nonna – 2.jpg"],
    format: "jpeg",
    pages: 2,
    resolution: 200,
    color: "gray",
    createdAt: SCAN_NOW - 17 * HOUR,
    bytes: 1_380_000,
  },
  {
    id: `${SCAN_NOW - 33 * 24 * HOUR}-1`,
    name: "Contratto affitto",
    files: ["Contratto affitto.pdf"],
    format: "pdf",
    pages: 6,
    resolution: 600,
    color: "gray",
    createdAt: SCAN_NOW - 33 * 24 * HOUR,
    bytes: 5_400_000,
  },
];

export const SCENARIOS = {
  pronta: ready,
  "carta-finita": {
    ...ready,
    status: status({ state: "stopped", reasons: [reason("media-empty", "error")] }),
  },
  "coperchio-aperto": {
    ...ready,
    status: status({ state: "stopped", reasons: [reason("door-open", "error")] }),
  },
  "carta-inceppata": {
    ...ready,
    status: status({ state: "stopped", reasons: [reason("media-jam", "error")] }),
  },
  "inchiostro-basso": {
    ...ready,
    status: status({ markers: INKS_LOW, reasons: [reason("marker-supply-low", "warning")] }),
  },
  "in-stampa": { ...ready, status: status({ state: "processing" }) },
  /** Dopo 5 minuti ferma la OfficeJet va in risparmio energetico: per IPP resta "idle" */
  "risparmio-energetico": { ...ready, status: status({ powerSave: true }) },
  /** Come all'avvio vero: il primo stato non sa ancora del risparmio, dal secondo sì */
  "risparmio-da-leggere": { ...ready, status: status({ powerSave: true }), powerSaveUnreadFirst: true },
  /** Come la stampante vera durante un lavoro: carta finita, ma solo come avviso leggero */
  "carta-finita-in-stampa": {
    ...ready,
    status: status({ state: "processing", reasons: [reason("media-empty", "report")] }),
  },
  "non-risponde": { status: null, found: [] },
  /** La stampa non risponde, lo scanner sì (src-tauri/src/stall.rs) */
  "stampa-bloccata": {
    status: null,
    statusError: {
      kind: "stalled",
      message: "la stampante è accesa ma la stampa non risponde",
      retryInMs: 1_500,
    },
    found: [FOUND],
  },
  /** Non risponde al vecchio indirizzo; la ricerca la ritrova a un altro */
  "nuovo-indirizzo": { status: null, found: [{ ...FOUND, address: "192.168.1.40" }] },
  "nessuna-stampante": { ...ready, found: [] },
  "stampa-rifiutata": {
    ...ready,
    rejectPrint: {
      kind: "rejected",
      message: "la stampante non accetta queste opzioni o questo formato (codice IPP 0x040B)",
    },
  },
  "alimentatore-vuoto": { ...ready, adf: "empty" },
  /** Si inceppa dopo due pagine (FeederProblem::Jam in escl/stop.rs) */
  "alimentatore-inceppato": {
    ...ready,
    feederStop: { pages: 2, reason: "un foglio si è inceppato nell'alimentatore" },
  },
  archivio: { ...ready, archive: ARCHIVE },
  /**
   * Una stampante che dichiara il 10 × 15 senza bordi su carta fotografica
   * (media-col-database con margini a zero). Le misure si confrontano con
   * mezzo millimetro di margine: il 4 × 6 pollici (10,16 × 15,24 cm) è un
   * altro formato, e qui non ha il senza bordi.
   */
  "foto-senza-bordi": {
    ...ready,
    capabilities: { ...CAPABILITIES, zeroMargins: true },
    borderless: [{ keyword: "om_small-photo_100x150mm", widthHmm: 10000, heightHmm: 15000, mediaTypes: ["photographic-glossy"] }],
  },
} satisfies Record<string, Scenario>;

export type ScenarioName = keyof typeof SCENARIOS;

export const isScenario = (s: unknown): s is ScenarioName => typeof s === "string" && s in SCENARIOS;
