// Documenti: gruppi per giorno, filtri e ricerca per nome, e le parole del
// pannello di una stampa. Funzioni pure, con l'ora di adesso passata da fuori
// (le prove la fissano a SCAN_NOW).
import type { ArchiveEntry } from "../api";
import { formatRange } from "./pageRange";
import { mediaName, mediaTypeLabel, qualityLabel } from "./printOptions";
import type { PrintRecord } from "./printRecord";
import { formatBytes, formatWhen } from "./scan";
import { plural } from "./words";

/** Le scelte sopra la lista */
export type DocumentFilter = "tutti" | "scansioni" | "stampe" | "settimana";

export const FILTERS: { id: DocumentFilter; label: string }[] = [
  { id: "tutti", label: "Tutti" },
  { id: "scansioni", label: "Scansioni" },
  { id: "stampe", label: "Stampe" },
  { id: "settimana", label: "Questa settimana" },
];

export type DayGroup = "oggi" | "ieri" | "settimana" | "prima";

export const GROUP_LABELS: Record<DayGroup, string> = {
  oggi: "Oggi",
  ieri: "Ieri",
  settimana: "Questa settimana",
  prima: "Prima",
};

const GROUP_ORDER: DayGroup[] = ["oggi", "ieri", "settimana", "prima"];

/** Da quanti giorni di calendario (ora locale): 0 oggi, 1 ieri. Il futuro conta come oggi */
export function daysAgo(ms: number, now: number): number {
  const start = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  // round e non floor: con il cambio dell'ora legale un giorno dura 23 o 25 ore
  return Math.max(0, Math.round((start(now) - start(ms)) / 86_400_000));
}

/** Oggi = 0, Ieri = 1, Questa settimana = da 2 a 6 giorni fa, Prima = 7 o più */
export function dayGroup(ms: number, now: number): DayGroup {
  const days = daysAgo(ms, now);
  if (days === 0) return "oggi";
  if (days === 1) return "ieri";
  if (days < 7) return "settimana";
  return "prima";
}

/** Una stampa archiviata (archive_print); le voci senza `kind`, di prima, sono scansioni */
export const isPrint = (entry: ArchiveEntry) => entry.kind === "print";
export const isScan = (entry: ArchiveEntry) => !isPrint(entry);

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
 * La riga sotto il nome di un recente della Scrivania: "Scansione · 2 pagine ·
 * oggi, 09:12"; per una stampa le copie, se più di una ("Stampa · 2 copie ·
 * oggi, 10:40"), altrimenti le pagine ("Stampa · 1 pagina · oggi, 15:00")
 */
export function recentLine(entry: ArchiveEntry, now = Date.now()): string {
  const copies = copiesOf(entry);
  const what = isPrint(entry) ? "Stampa" : "Scansione";
  const amount = copies > 1 ? plural(copies, "copia", "copie") : plural(entry.pages, "pagina", "pagine");
  return `${what} · ${amount} · ${formatWhen(entry.createdAt, now)}`;
}

/**
 * La prima riga di dettaglio di un recente della Scrivania (tavola
 * cp/scrivania): per una stampa le pagine e, se più di una, le copie ("3
 * pagine, 2 copie"); per una scansione le pagine e il formato ("2 pagine, PDF")
 */
export function recentDetail(entry: ArchiveEntry): string {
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

/** Il filtro Questa settimana: gli ultimi 7 giorni, oggi e ieri compresi */
export const isThisWeek = (entry: ArchiveEntry, now: number) => daysAgo(entry.createdAt, now) < 7;

export function matchesFilter(entry: ArchiveEntry, filter: DocumentFilter, now: number): boolean {
  switch (filter) {
    case "tutti":
      return true;
    case "scansioni":
      return isScan(entry);
    case "stampe":
      return !isScan(entry);
    case "settimana":
      return isThisWeek(entry, now);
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

/** Il nome mostrato contiene il testo, senza distinguere maiuscole e minuscole. Vuoto = tutti */
export function matchesName(entry: ArchiveEntry, query: string): boolean {
  const q = query.trim().toLocaleLowerCase("it");
  return q === "" || documentTitle(entry).toLocaleLowerCase("it").includes(q);
}

/** Quanti documenti ha ogni filtro, prima della ricerca: i numeri dei chip non cambiano scrivendo */
export function filterCounts(entries: readonly ArchiveEntry[], now: number): Record<DocumentFilter, number> {
  const counts: Record<DocumentFilter, number> = { tutti: 0, scansioni: 0, stampe: 0, settimana: 0 };
  for (const e of entries) {
    for (const { id } of FILTERS) if (matchesFilter(e, id, now)) counts[id]++;
  }
  return counts;
}

/** I documenti da mostrare: filtro e ricerca insieme, dalla più recente */
export function visibleDocuments(
  entries: readonly ArchiveEntry[],
  { filter, query }: { filter: DocumentFilter; query: string },
  now: number,
): ArchiveEntry[] {
  return entries
    .filter((e) => matchesFilter(e, filter, now) && matchesName(e, query))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export interface DocumentGroup {
  id: DayGroup;
  label: string;
  entries: ArchiveEntry[];
}

/** Oggi, Ieri, Questa settimana, Prima: solo i gruppi con qualcosa, ognuno dalla più recente */
export function groupByDay(entries: readonly ArchiveEntry[], now: number): DocumentGroup[] {
  const sorted = [...entries].sort((a, b) => b.createdAt - a.createdAt);
  return GROUP_ORDER.map((id) => ({
    id,
    label: GROUP_LABELS[id],
    entries: sorted.filter((e) => dayGroup(e.createdAt, now) === id),
  })).filter((g) => g.entries.length > 0);
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Quando è uscita una stampa, da mettere dopo "Stampato": "oggi alle 10.40",
 * "ieri alle 17.05", "lunedì alle 09.30" in questa settimana, poi "il 2
 * dicembre" (con l'anno se non è quest'anno)
 */
export function formatPrinted(ms: number, now: number): string {
  const d = new Date(ms);
  const time = `alle ${pad(d.getHours())}.${pad(d.getMinutes())}`;
  const days = daysAgo(ms, now);
  if (days === 0) return `oggi ${time}`;
  if (days === 1) return `ieri ${time}`;
  if (days < 7) return `${d.toLocaleDateString("it-IT", { weekday: "long" })} ${time}`;
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  const date = d.toLocaleDateString("it-IT", { day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) });
  // "l'8 dicembre", "l'11 dicembre", "l'1 dicembre"
  return `${[1, 8, 11].includes(d.getDate()) ? "l'" : "il "}${date}`;
}

/** La riga sotto il nome di una stampa: "Stampato oggi alle 10.40 · 3 pagine, 1,2 MB" */
export const printedLine = (entry: ArchiveEntry, now: number) =>
  `Stampato ${formatPrinted(entry.createdAt, now)} · ${plural(entry.pages, "pagina", "pagine")}, ${formatBytes(entry.bytes)}`;

/** Le pagine stampate: "1-2 di 3", "Tutte e 3", "1 di 1" */
function pagesWords(order: readonly number[], pages: number): string {
  const range = formatRange(order, pages);
  if (range !== "") return `${range} di ${pages}`;
  return pages === 1 ? "1 di 1" : `Tutte e ${pages}`;
}

const MB = 1_048_576;

/**
 * La riga dello spazio sotto l'elenco (archive_usage): i MB interi
 * arrotondati, con il punto ogni tre cifre messo a mano (Intl it-IT non
 * raggruppa i numeri di quattro cifre).
 */
export function usageText({ bytes, prints }: { bytes: number; prints: number }): string {
  if (prints === 0) return "Nessuna copia di stampa salvata";
  if (bytes < MB) return "Le copie delle stampe occupano meno di 1 MB";
  const mb = String(Math.round(bytes / MB)).replace(/\B(?=(\d{3})+$)/g, ".");
  return `Le copie delle stampe occupano ${mb} MB`;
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
    ["Carta", `${mediaName(s.media)}, ${mediaTypeLabel(s.mediaType).toLocaleLowerCase("it")}`],
    ["Qualità", qualityLabel(s.quality)],
    ["Fronte e retro", twoSided ? "Sì, in due giri" : "No"],
  );
  return rows;
}
