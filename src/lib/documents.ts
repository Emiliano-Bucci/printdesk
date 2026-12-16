// Documenti: gruppi per giorno, filtri e ricerca per nome. Funzioni pure,
// con l'ora di adesso passata da fuori (le prove la fissano a SCAN_NOW).
import type { ArchiveEntry } from "../api";

/** Le scelte sopra la lista. Stampe resta a 0 finché le stampe non si archiviano */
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

/** Per ora l'archivio ha solo scansioni: le stampe arrivano quando si archiviano */
export const isScan = (_entry: ArchiveEntry) => true;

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

/** Il nome contiene il testo, senza distinguere maiuscole e minuscole. Vuoto = tutti */
export function matchesName(entry: ArchiveEntry, query: string): boolean {
  const q = query.trim().toLocaleLowerCase("it");
  return q === "" || entry.name.toLocaleLowerCase("it").includes(q);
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
