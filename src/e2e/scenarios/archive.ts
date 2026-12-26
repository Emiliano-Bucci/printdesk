// Le scansioni e le stampe già salvate, all'ora fissa delle prove.
import type { ArchiveEntry } from "../../api";
import type { PrintRecord } from "../../lib/printRecord";
import { ready } from "./printer";
import type { Scenario } from "./scenario";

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

/** Un istante del dicembre 2026 (o prima), ora di Roma: "2026-12-14T17:12" */
const rome = (when: string) => Date.parse(`${when}:00+01:00`);

/** Una scansione come la salva archive.rs, con i nomi dei file che sceglie */
function scan(
  n: number,
  name: string,
  when: string,
  { format = "pdf", pages = 1, resolution = 300, color = "gray", bytes = 400_000 }: Partial<ArchiveEntry> = {},
): ArchiveEntry {
  const createdAt = rome(when);
  const files =
    format === "pdf"
      ? [`${name}.pdf`]
      : pages === 1
        ? [`${name}.jpg`]
        : Array.from({ length: pages }, (_, i) => `${name} – ${i + 1}.jpg`);
  return { id: `${createdAt}-${n}`, name, files, format, pages, resolution, color, createdAt, bytes };
}

/**
 * Ventiquattro scansioni in giorni diversi, rispetto a SCAN_NOW (martedì 15
 * dicembre 2026, 10.12): 3 di oggi, 4 di ieri, 7 di questa settimana (da 2 a 6
 * giorni fa, con il 9 dicembre alle 00.05 sul confine) e 10 di prima (dall'8
 * dicembre alle 23.59, 7 giorni fa). Quattro bollette, scritte in modi diversi,
 * per la ricerca. L'ordine lo fa list_scans, dalla più recente.
 */
export const ARCHIVE_24: ArchiveEntry[] = [
  // Oggi
  scan(24, "Scansione 2026-12-15 09.40", "2026-12-15T09:40", { pages: 3, color: "color", bytes: 1_200_000 }),
  scan(23, "Bolletta luce", "2026-12-15T09:12", { pages: 2, color: "color", bytes: 842_000 }),
  scan(22, "Modulo iscrizione", "2026-12-15T08:05"),
  // Ieri
  scan(21, "Ricetta nonna", "2026-12-14T17:12", { format: "jpeg", pages: 2, resolution: 200, bytes: 1_380_000 }),
  scan(20, "Bolletta gas", "2026-12-14T11:30", { color: "color", bytes: 512_000 }),
  scan(19, "Scontrino farmacia", "2026-12-14T09:05", { format: "jpeg", resolution: 200, bytes: 210_000 }),
  scan(18, "Disegno di Marta", "2026-12-14T08:20", { format: "jpeg", resolution: 600, color: "color", bytes: 3_100_000 }),
  // Questa settimana: da 2 a 6 giorni fa
  scan(17, "Verbale condominio", "2026-12-13T16:45", { pages: 4, bytes: 1_600_000 }),
  scan(16, "Pagella primo quadrimestre", "2026-12-12T10:00", { pages: 2, color: "color", bytes: 980_000 }),
  scan(15, "BOLLETTA acqua", "2026-12-11T18:20", { color: "color", bytes: 450_000 }),
  scan(14, "Biglietti treno", "2026-12-11T09:15", { pages: 2, color: "color", bytes: 760_000 }),
  scan(13, "Certificato medico", "2026-12-10T12:00"),
  scan(12, "Foto vacanze", "2026-12-09T15:30", { format: "jpeg", pages: 3, resolution: 600, color: "color", bytes: 7_400_000 }),
  scan(11, "Garanzia lavatrice", "2026-12-09T00:05"),
  // Prima: 7 giorni o più
  scan(10, "Ricevuta bonifico", "2026-12-08T23:59"),
  scan(9, "Libretto auto", "2026-12-05T10:00", { pages: 2, bytes: 830_000 }),
  scan(8, "Dichiarazione redditi", "2026-12-02T15:20", { pages: 6, resolution: 600, bytes: 5_400_000 }),
  scan(7, "Tessera sanitaria", "2026-11-28T11:00", { color: "color", bytes: 300_000 }),
  scan(6, "Preventivo idraulico", "2026-11-20T09:30"),
  scan(5, "Bolletta telefono", "2026-11-15T19:00", { pages: 2, bytes: 640_000 }),
  scan(4, "Contratto affitto", "2026-11-12T09:12", { pages: 6, resolution: 600, bytes: 5_400_000 }),
  scan(3, "Carta d'identità", "2026-11-03T10:40", { format: "jpeg", pages: 2, color: "color", bytes: 2_200_000 }),
  scan(2, "Lettera banca", "2026-10-20T14:00"),
  scan(1, "Atto di nascita", "2026-09-02T16:10", { pages: 2, bytes: 720_000 }),
];

/** 15 dicembre 2026, 11.00 a Roma: l'ora dello scenario "documenti-stampe", così la stampa delle 10.40 è di oggi */
export const PRINTS_NOW = Date.parse("2026-12-15T11:00:00+01:00");

/** Una stampa come la salva archive/prints.rs, con il suo impostazioni.json */
function print(n: number, name: string, when: string, file: { format: "pdf" | "jpeg"; pages: number; bytes: number }, record: Omit<PrintRecord, "version">) {
  const createdAt = rome(when);
  const id = `${createdAt}-${n}`;
  const entry: ArchiveEntry = {
    id,
    name,
    files: [`stampe/${id}/${name}.${file.format === "pdf" ? "pdf" : "jpg"}`],
    format: file.format,
    pages: file.pages,
    resolution: 0,
    color: record.settings.color ? "color" : "gray",
    createdAt,
    bytes: file.bytes,
    kind: "print",
    copies: record.settings.copies,
  };
  return { entry, record: { version: 1, ...record } satisfies PrintRecord };
}

const A4 = { media: "iso_a4_210x297mm", mediaType: "stationery", quality: "normal", borderless: false } as const;

/**
 * Quattro stampe. La prima è quella scelta nella tavola cp/documenti:
 * relazione.pdf di oggi alle 10.40, 3 pagine e 1,2 MB, 2 copie di tutte e 3
 * le pagine a colori su A4 comune, margini normali, solo fronte.
 */
export const PRINTS = [
  print(
    28,
    "relazione",
    "2026-12-15T10:40",
    { format: "pdf", pages: 3, bytes: 1_200_000 },
    {
      settings: { ...A4, color: true, copies: 2, duplex: false },
      pages: 3,
      order: [1, 2, 3],
      fit: "fit",
      turns: {},
      duplex: null,
    },
  ),
  print(
    27,
    "modulo-firmato",
    "2026-12-14T15:00",
    { format: "pdf", pages: 1, bytes: 180_000 },
    { settings: { ...A4, color: false, copies: 1, duplex: false }, pages: 1, order: [1], fit: "fit", turns: {}, duplex: null },
  ),
  print(
    26,
    "foto-mare",
    "2026-12-12T16:30",
    { format: "jpeg", pages: 1, bytes: 2_400_000 },
    {
      settings: { media: "om_small-photo_100x150mm", mediaType: "photographic-glossy", quality: "high", borderless: true, color: true, copies: 1, duplex: false },
      pages: 1,
      order: [1],
      fit: "fill",
      turns: {},
      duplex: null,
    },
  ),
  print(
    25,
    "biglietti-treno",
    "2026-12-11T08:50",
    { format: "pdf", pages: 2, bytes: 640_000 },
    { settings: { ...A4, color: false, copies: 1, duplex: false }, pages: 2, order: [1, 2], fit: "fit", turns: {}, duplex: null },
  ),
];

const DAY = 24 * HOUR;
/** 1 MB come lo conta il testo dello spazio (1.048.576 byte) */
export const MB = 1_048_576;

/** Una stampa PDF di una pagina da 1 MB, salvata `days` giorni prima di SCAN_NOW */
function agedPrint(n: number, name: string, days: number) {
  const createdAt = SCAN_NOW - days * DAY;
  const id = `${createdAt}-${n}`;
  const entry: ArchiveEntry = {
    id,
    name,
    files: [`stampe/${id}/${name}.pdf`],
    format: "pdf",
    pages: 1,
    resolution: 0,
    color: "gray",
    createdAt,
    bytes: MB,
    kind: "print",
    copies: 1,
  };
  const record: PrintRecord = {
    version: 1,
    settings: { ...A4, color: false, copies: 1, duplex: false },
    pages: 1,
    order: [1],
    fit: "fit",
    turns: {},
    duplex: null,
  };
  return { entry, record };
}

/**
 * Lo scenario "documenti-spazio" (lotto 5, T2): tre stampe da 1 MB di 10, 45
 * e 100 giorni fa e una scansione di 200 giorni fa, rispetto a SCAN_NOW. Le
 * copie delle stampe occupano 3 MB.
 */
export const SPACE_PRINTS = [
  agedPrint(43, "ricevuta-recente", 10),
  agedPrint(42, "biglietto-concerto", 45),
  agedPrint(41, "vecchio-modulo", 100),
];
export const SPACE_SCAN: ArchiveEntry = {
  id: `${SCAN_NOW - 200 * DAY}-40`,
  name: "Atto notarile",
  files: ["Atto notarile.pdf"],
  format: "pdf",
  pages: 3,
  resolution: 300,
  color: "gray",
  createdAt: SCAN_NOW - 200 * DAY,
  bytes: 2_600_000,
};
const SPACE_ARCHIVE = { archive: [...SPACE_PRINTS.map((p) => p.entry), SPACE_SCAN], prints: Object.fromEntries(SPACE_PRINTS.map((p) => [p.entry.id, p.record])) };

export const ARCHIVE_SCENARIOS = {
  /** Lo spazio delle copie delle stampe e `Tieni le stampe per…` (lotto 5, T2) */
  "documenti-spazio": { ...ready, ...SPACE_ARCHIVE },
  /** Come "documenti-spazio", ma prune_prints fallisce */
  "documenti-spazio-pulizia-errore": {
    ...ready,
    ...SPACE_ARCHIVE,
    pruneError: { kind: "archive", message: "permesso negato (os error 13)" },
  },
  /** Come "documenti-spazio", ma prune_prints resta in sospeso finché la prova non lo libera */
  "documenti-spazio-pulizia-ferma": { ...ready, ...SPACE_ARCHIVE, pruneHeld: true },
  /** Come "documenti-spazio", ma archive_usage fallisce */
  "documenti-spazio-spazio-errore": {
    ...ready,
    ...SPACE_ARCHIVE,
    usageError: { kind: "archive", message: "cartella stampe illeggibile" },
  },

  archivio: { ...ready, archive: ARCHIVE },
  /** La pagina Documenti piena: gruppi, ricerca e filtri */
  documenti: { ...ready, archive: ARCHIVE_24 },
  /** Le 24 scansioni e 4 stampe (PRINTS), alle 11.00: lo stato dell'artboard 08-documenti */
  "documenti-stampe": {
    ...ready,
    archive: [...ARCHIVE_24, ...PRINTS.map((p) => p.entry)].sort((a, b) => b.createdAt - a.createdAt),
    prints: Object.fromEntries(PRINTS.map((p) => [p.entry.id, p.record])),
    now: PRINTS_NOW,
  },
  /**
   * Scansioni e stampe come in "documenti-stampe", ma fino al 14 dicembre
   * 2026 alle 15.00 e con l'ora alle 16.00: il recente più nuovo è
   * modulo-firmato.pdf, una stampa di una copia sola, di un'ora prima
   */
  "scrivania-stampa-una-copia": {
    ...ready,
    archive: [...ARCHIVE_24, ...PRINTS.map((p) => p.entry)]
      .filter((e) => e.createdAt <= rome("2026-12-14T15:00"))
      .sort((a, b) => b.createdAt - a.createdAt),
    prints: Object.fromEntries(PRINTS.map((p) => [p.entry.id, p.record])),
    now: rome("2026-12-14T16:00"),
  },
} satisfies Record<string, Scenario>;

/**
 * I documenti delle tavole della Scrivania con una fascia (T8): le 4 stampe di
 * PRINTS e le 20 scansioni più recenti di ARCHIVE_24, cioè «Documenti 24»
 * nella barra laterale e gli stessi recenti di "documenti-stampe"
 */
export const DOCUMENTS = {
  archive: [...ARCHIVE_24.slice(0, 20), ...PRINTS.map((p) => p.entry)].sort((a, b) => b.createdAt - a.createdAt),
  prints: Object.fromEntries(PRINTS.map((p) => [p.entry.id, p.record])),
  now: PRINTS_NOW,
} satisfies Partial<Scenario>;
