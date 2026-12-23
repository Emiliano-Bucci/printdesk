// Documenti: gruppi per giorno, filtri e ricerca per nome, e le parole del
// pannello di una stampa. Funzioni pure, con l'ora di adesso passata da fuori
// (le prove la fissano a SCAN_NOW).
import type { ArchiveEntry } from "../api";
import { formatRange } from "./pageRange";
import { mediaName, mediaTypeLabel } from "./printOptions";
import type { PrintRecord } from "./printRecord";
import { formatBytes } from "./scan";
import { plural } from "./words";

/** Le scelte sopra la lista */
export type DocumentFilter = "tutti" | "scansioni" | "stampe" | "fogli";

export const FILTERS: { id: DocumentFilter; label: string }[] = [
  { id: "tutti", label: "Tutti" },
  { id: "scansioni", label: "Scansioni" },
  { id: "stampe", label: "Stampe" },
  { id: "fogli", label: "Fogli composti" },
];

/** Da quanti giorni di calendario (ora locale): 0 oggi, 1 ieri. Il futuro conta come oggi */
export function daysAgo(ms: number, now: number): number {
  const start = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  // round e non floor: con il cambio dell'ora legale un giorno dura 23 o 25 ore
  return Math.max(0, Math.round((start(now) - start(ms)) / 86_400_000));
}

/**
 * Il titolo del gruppo di un giorno: "Oggi", "Ieri", poi il giorno con la
 * data ("Sabato 13 dicembre"), con l'anno se non è quest'anno
 */
export function dayLabel(ms: number, now: number): string {
  const days = daysAgo(ms, now);
  if (days === 0) return "Oggi";
  if (days === 1) return "Ieri";
  const d = new Date(ms);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  const text = d.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) });
  return text.charAt(0).toLocaleUpperCase("it") + text.slice(1);
}

/** Il giorno di calendario (ora locale) come chiave: "2026-12-15". Il futuro conta come oggi */
function dayKey(ms: number, now: number): string {
  const d = new Date(Math.min(ms, now));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Una stampa archiviata (archive_print); le voci senza `kind`, di prima, sono scansioni */
export const isPrint = (entry: ArchiveEntry) => entry.kind === "print";
/** Un foglio composto (save_composition): si riapre nella sua schermata, non nell'editor */
export const isComposed = (entry: ArchiveEntry) => entry.kind === "composition";
export const isScan = (entry: ArchiveEntry) => !isPrint(entry) && !isComposed(entry);

const composedSheets = (entry: ArchiveEntry) => plural(entry.pages, "foglio composto", "fogli composti");

/** Le copie stampate: 1 per una scansione o una stampa di una copia sola */
export const copiesOf = (entry: ArchiveEntry) => (isPrint(entry) ? Math.max(1, entry.copies ?? 1) : 1);

/**
 * Il nome da mostrare: per una scansione il suo nome, per una stampa il file
 * copiato ("relazione.pdf"), come lo si è scelto per stamparlo
 */
export function documentTitle(entry: ArchiveEntry): string {
  const file = isPrint(entry) ? entry.files[0] : undefined;
  return file ? file.slice(file.lastIndexOf("/") + 1) : entry.name;
}

/**
 * La prima riga di dettaglio di un recente della Scrivania (tavola
 * cp/scrivania): per una stampa le pagine e, se più di una, le copie ("3
 * pagine, 2 copie"); per un foglio composto quanti sono; per una scansione le pagine e il formato ("2 pagine, PDF")
 */
export function recentDetail(entry: ArchiveEntry): string {
  if (isComposed(entry)) return composedSheets(entry);
  const pages = plural(entry.pages, "pagina", "pagine");
  if (isPrint(entry)) {
    const copies = copiesOf(entry);
    return copies > 1 ? `${pages}, ${plural(copies, "copia", "copie")}` : pages;
  }
  return `${pages}, ${entry.format === "pdf" ? "PDF" : "JPG"}`;
}

/**
 * La seconda riga: quando. "oggi alle 10.40", "ieri", il giorno della
 * settimana, poi "12 nov" (con l'anno se non è quest'anno)
 */
export function recentWhen(ms: number, now: number): string {
  const d = new Date(ms);
  const days = daysAgo(ms, now);
  if (days === 0) return `oggi alle ${pad(d.getHours())}.${pad(d.getMinutes())}`;
  if (days === 1) return "ieri";
  if (days < 7) return d.toLocaleDateString("it-IT", { weekday: "long" });
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString("it-IT", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

export function matchesFilter(entry: ArchiveEntry, filter: DocumentFilter): boolean {
  switch (filter) {
    case "tutti":
      return true;
    case "scansioni":
      return isScan(entry);
    case "stampe":
      return isPrint(entry);
    case "fogli":
      return isComposed(entry);
  }
}

/** Il nome di un documento, in byte: come MAX_NAME_BYTES di archive/names.rs */
export const MAX_NAME_BYTES = 150;

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const utf8 = new TextEncoder();

/**
 * Un nome che Rinomina può mandare a rename_document, già senza spazi ai lati:
 * le stesse regole di is_document_name in archive/names.rs. Niente separatori,
 * due punti o caratteri di controllo, non nascosto, non finisce con un punto o
 * uno spazio, non riservato, al massimo MAX_NAME_BYTES byte.
 */
export function isValidDocumentName(name: string): boolean {
  if (name === "" || utf8.encode(name).length > MAX_NAME_BYTES) return false;
  if (name.startsWith(".") || name.endsWith(".") || name.endsWith(" ")) return false;
  if (/[/:\\\u0000-\u001f\u007f-\u009f]/.test(name)) return false;
  // Windows guarda la parte prima del primo punto, senza spazi finali
  return !RESERVED.test(name.split(".")[0].trimEnd());
}

/**
 * Il nome è già di un altro documento, senza guardare le maiuscole (come
 * rename_with in archive.rs, che controlla anche i nomi dei file)
 */
export function isNameTaken(entries: readonly ArchiveEntry[], id: string, name: string): boolean {
  const lower = name.trim().toLocaleLowerCase("it");
  return entries.some((e) => e.id !== id && e.name.toLocaleLowerCase("it") === lower);
}

/** Il nome mostrato contiene il testo, senza distinguere maiuscole e minuscole. Vuoto = tutti */
export function matchesName(entry: ArchiveEntry, query: string): boolean {
  const q = query.trim().toLocaleLowerCase("it");
  return q === "" || documentTitle(entry).toLocaleLowerCase("it").includes(q);
}

/** Quanti documenti ha ogni filtro, prima della ricerca: i numeri dei chip non cambiano scrivendo */
export function filterCounts(entries: readonly ArchiveEntry[]): Record<DocumentFilter, number> {
  const counts: Record<DocumentFilter, number> = { tutti: 0, scansioni: 0, stampe: 0, fogli: 0 };
  for (const e of entries) {
    for (const { id } of FILTERS) if (matchesFilter(e, id)) counts[id]++;
  }
  return counts;
}

/** I documenti da mostrare: filtro e ricerca insieme, dalla più recente */
export function visibleDocuments(entries: readonly ArchiveEntry[], { filter, query }: { filter: DocumentFilter; query: string }): ArchiveEntry[] {
  return entries.filter((e) => matchesFilter(e, filter) && matchesName(e, query)).sort((a, b) => b.createdAt - a.createdAt);
}

export interface DocumentGroup {
  /** Il giorno: "2026-12-15" */
  id: string;
  label: string;
  entries: ArchiveEntry[];
}

/** Un gruppo per giorno di calendario, dal più recente, ognuno dalla più recente: Oggi, Ieri, poi le date */
export function groupByDay(entries: readonly ArchiveEntry[], now: number): DocumentGroup[] {
  const sorted = [...entries].sort((a, b) => b.createdAt - a.createdAt);
  const groups: DocumentGroup[] = [];
  for (const e of sorted) {
    const id = dayKey(e.createdAt, now);
    const last = groups[groups.length - 1];
    if (last?.id === id) last.entries.push(e);
    else groups.push({ id, label: dayLabel(e.createdAt, now), entries: [e] });
  }
  return groups;
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Quando, da mettere dopo "Stampata" o "Scansionata": "oggi alle 10.40",
 * "ieri alle 17.05", "lunedì alle 9.30" in questa settimana, poi "il 2
 * dicembre" (con l'anno se non è quest'anno)
 */
export function formatPrinted(ms: number, now: number): string {
  const d = new Date(ms);
  const time = `alle ${d.getHours()}.${pad(d.getMinutes())}`;
  const days = daysAgo(ms, now);
  if (days === 0) return `oggi ${time}`;
  if (days === 1) return `ieri ${time}`;
  if (days < 7) return `${d.toLocaleDateString("it-IT", { weekday: "long" })} ${time}`;
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  const date = d.toLocaleDateString("it-IT", { day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) });
  // "l'8 dicembre", "l'11 dicembre", "l'1 dicembre"
  return `${[1, 8, 11].includes(d.getDate()) ? "l'" : "il "}${date}`;
}

/**
 * La riga sotto il nome nel pannello: "Stampata oggi alle 10.40", "Scansionata
 * ieri alle 9.12". Di un foglio composto la data è quella dell'ultimo salvataggio
 */
export const whenLine = (entry: ArchiveEntry, now: number) =>
  `${isPrint(entry) ? "Stampata" : isComposed(entry) ? "Modificato" : "Scansionata"} ${formatPrinted(entry.createdAt, now)}`;

/** Sotto una scheda: "Stampa, 3 pagine", "Scansione, 1 pagina", "2 fogli composti" */
export const cardLine = (entry: ArchiveEntry) =>
  isComposed(entry) ? composedSheets(entry) : `${isPrint(entry) ? "Stampa" : "Scansione"}, ${plural(entry.pages, "pagina", "pagine")}`;

/** Le righe dei dati di una scansione nel pannello */
export function scanRows(entry: ArchiveEntry): [string, string][] {
  return [
    ["Pagine", String(entry.pages)],
    ["Formato", entry.format === "pdf" ? "PDF" : entry.files.length > 1 ? `JPG, ${entry.files.length} immagini` : "JPG"],
    ["Qualità", `${entry.resolution} dpi`],
    ["Colore", entry.color === "color" ? "A colori" : "In grigi"],
    ["Dimensione", formatBytes(entry.bytes)],
  ];
}

/** Le righe dei dati di un foglio composto nel pannello */
export const composedRows = (entry: ArchiveEntry): [string, string][] => [
  ["Fogli", String(entry.pages)],
  ["Dimensione", formatBytes(entry.bytes)],
];

/** Le pagine stampate: "1-2 di 3", "Tutte e 3", "1 di 1" */
function pagesWords(order: readonly number[], pages: number): string {
  const range = formatRange(order, pages);
  if (range !== "") return `${range} di ${pages}`;
  return pages === 1 ? "1 di 1" : `Tutte e ${pages}`;
}

const MB = 1_048_576;

/**
 * Lo spazio delle copie delle stampe, dopo «Copie delle stampe:» (archive_usage):
 * "0 MB" senza copie, "meno di 1 MB", poi i MB interi arrotondati, con il
 * punto ogni tre cifre messo a mano (Intl it-IT non raggruppa i numeri di
 * quattro cifre).
 */
export function usageSize(bytes: number): string {
  if (bytes <= 0) return "0 MB";
  if (bytes < MB) return "meno di 1 MB";
  return `${String(Math.round(bytes / MB)).replace(/\B(?=(\d{3})+$)/g, ".")} MB`;
}

/**
 * Le impostazioni usate da una stampa, riga per riga, dal record riletto con
 * parsePrintRecord (print_settings). null se non ci sono: il testo non è
 * JSON o mancano le impostazioni. Le pagine e il fronte e retro guardano
 * anche l'ordine, se c'è: con una pagina sola il fronte e retro non conta.
 */
export function printSettingsRows(record: Partial<PrintRecord> | null): [string, string][] | null {
  const s = record?.settings;
  if (!s) return null;
  const order = record.order;
  const pages = record.pages;
  const twoSided = s.duplex && (order ? order.length > 1 : true);
  const rows: [string, string][] = [["Copie", String(s.copies)]];
  if (order && pages) rows.push(["Pagine", pagesWords(order, pages)]);
  rows.push(
    ["Colore", s.color ? "A colori" : "In bianco e nero"],
    // "A4, comune": la riga dice già Carta
    ["Carta", `${mediaName(s.media)}, ${mediaTypeLabel(s.mediaType).toLocaleLowerCase("it").replace(/^carta\s+/, "")}`],
    ["Margini", s.borderless ? "Senza bordi" : "Normali"],
    ["Fronte e retro", twoSided ? "Sì, in due giri" : "No"],
  );
  return rows;
}
