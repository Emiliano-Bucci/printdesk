// La stampante degli scenari: indirizzo, capacità, stato e inchiostri.
// Valori ricalcati sulla HP OfficeJet 3833 vera (ipptool, 2026-12-15).
// Qui la stampante e il suo stato; gli scenari di stampa, scansione e archivio
// stanno nei file accanto.
import type { Capabilities, FoundPrinter, PrinterStatus, Reason } from "../../api";
import type { Scenario } from "./scenario";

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

/** La seconda stampante della tavola cp/ricerca: solo stampa, senza scanner */
export const BROTHER: FoundPrinter = {
  name: "Brother HL-L2350DW series",
  model: "Brother HL-L2350DW",
  hostname: "BRW000000000077.local.",
  address: "192.168.1.77",
  port: 631,
  path: "ipp/print",
  uuid: "urn:uuid:00000000-0000-1000-8000-000000000077",
  adminUrl: "http://192.168.1.77/",
  canScan: false,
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

export const INKS_OK: PrinterStatus["markers"] = [
  { name: "tri-color ink", kind: "color", colors: ["#00FFFF", "#FF00FF", "#FFFF00"], level: 70, lowLevel: 1 },
  { name: "black ink", kind: "black", colors: ["#000000"], level: 80, lowLevel: 1 },
];

const INKS_LOW: PrinterStatus["markers"] = [
  { name: "tri-color ink", kind: "color", colors: ["#00FFFF", "#FF00FF", "#FFFF00"], level: 12, lowLevel: 1 },
  { name: "black ink", kind: "black", colors: ["#000000"], level: 30, lowLevel: 1 },
];

export function status(patch: Partial<PrinterStatus> = {}): PrinterStatus {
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

export const reason = (keyword: string, severity: Reason["severity"]): Reason => ({ keyword, severity });

export const ready: Scenario = { status: status(), found: [FOUND] };

/** Stato della stampante, risparmio energetico, ricerca in rete */
export const PRINTER_SCENARIOS = {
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
  /** Tolta la cartuccia a colori: la stampante non la elenca più */
  "cartuccia-mancante": {
    ...ready,
    status: status({ state: "stopped", markers: INKS_LOW.slice(1), reasons: [reason("marker-supply-missing", "error")] }),
  },
  "cartuccia-vuota": {
    ...ready,
    status: status({
      state: "stopped",
      markers: INKS_LOW.map((m) => (m.kind === "color" ? { ...m, level: 0 } : m)),
      reasons: [reason("marker-supply-empty", "error")],
    }),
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
} satisfies Record<string, Scenario>;
