// Le pagine da stampare scritte a mano: "1-3, 5". L'ordine del testo è
// l'ordine di stampa ("5, 1-3" stampa la 5 per prima).
import { plural } from "./words";

export type RangeResult = { ok: true; pages: number[] } | { ok: false; error: string };

/** Oltre, il testo non è un intervallo ragionevole: si rifiuta senza leggerlo */
export const MAX_RANGE_CHARS = 300;

/** I trattini che si scrivono per un intervallo: il segno meno (U+2212) arriva da chi copia */
const DASHES = /\s*[-\u2013\u2014\u2212]\s*/g;

const all = (total: number) => Array.from({ length: total }, (_, i) => i + 1);

/**
 * Le pagine del testo, in ordine di stampa, ognuna una volta sola (vale la
 * prima): mai più di `total`. Vuoto: tutte. "5-3" va all'indietro; "3-"
 * arriva all'ultima, "-3" parte dalla prima.
 */
export function parseRange(text: string, total: number): RangeResult {
  if (!(total >= 1)) return { ok: false, error: "Il file non ha pagine da stampare." };
  const clean = text.trim();
  if (!clean) return { ok: true, pages: all(total) };
  if (clean.length > MAX_RANGE_CHARS) return { ok: false, error: "Il testo delle pagine è troppo lungo." };
  const out: number[] = [];
  const seen = new Set<number>();
  const add = (n: number) => {
    if (!seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  };
  const missing = (n: number) =>
    ({ ok: false, error: `Il file ha ${plural(total, "pagina", "pagine")}: la pagina ${n} non c'è.` }) as const;

  // "1 - 3" è un intervallo: gli spazi attorno al trattino non separano
  for (const raw of clean.replace(DASHES, "-").split(/[,;\s]+/)) {
    if (!raw) continue;
    // "5", "1-3", "3-" (fino all'ultima), "-3" (dalla prima); "-" da solo no
    const m = /^(\d{1,4})?(-(\d{1,4})?)?$/.exec(raw);
    if (!m || raw === "-") return { ok: false, error: `Non capisco "${raw}": scrivi le pagine così, 1-3, 5.` };
    const from = m[1] === undefined ? 1 : Number(m[1]);
    const to = m[2] === undefined ? from : m[3] === undefined ? total : Number(m[3]);
    for (const n of [from, to]) if (n < 1 || n > total) return missing(n);
    const step = from <= to ? 1 : -1;
    // Ci sono già tutte: il resto del testo si controlla, ma non aggiunge niente
    for (let n = from; n !== to + step && out.length < total; n += step) add(n);
  }
  // Solo separatori ("," o " - " a metà): niente da stampare
  if (out.length === 0) return { ok: false, error: "Scrivi almeno una pagina, per esempio 1-3, 5." };
  return { ok: true, pages: out };
}

/**
 * Le pagine come si scrivono: [1, 2, 3, 5] è "1-3, 5", [2, 1] è "2, 1". Tutte,
 * nel loro ordine, sono il testo vuoto (cioè "Tutte").
 */
export function formatRange(pages: readonly number[], total: number): string {
  if (pages.length === total && pages.every((p, i) => p === i + 1)) return "";
  const parts: string[] = [];
  for (let i = 0; i < pages.length; ) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
    parts.push(j > i ? `${pages[i]}-${pages[j]}` : String(pages[i]));
    i = j + 1;
  }
  return parts.join(", ");
}

/**
 * Le pagine nella colonna dell'editor: tutte, nell'ordine in cui si vedono
 * (riordinate trascinando), con quelle tolte dalla stampa. Il campo "Pagine" e
 * le caselle sono la stessa cosa: togliere la 3 scrive "1-2", scrivere "1, 3"
 * toglie la 2.
 */
export interface PageList {
  readonly order: readonly number[];
  readonly off: ReadonlySet<number>;
}

export const allPages = (total: number): PageList => ({ order: all(total), off: new Set() });

/** Le pagine da stampare, in ordine */
export const chosenPages = (list: PageList): number[] => list.order.filter((p) => !list.off.has(p));

/** Il testo del campo "Pagine" per questa colonna */
export const rangeOf = (list: PageList): string => formatRange(chosenPages(list), list.order.length);

/**
 * La colonna dopo un intervallo scritto: le pagine scritte nel loro ordine, e
 * ogni pagina tolta subito dopo quella che la precede di numero (o in cima).
 * Il posto che aveva prima nella colonna non conta: l'ordine lo decide il
 * campo. Con un intervallo in ordine, come "1-3, 5", la colonna resta
 * 1, 2, 3, 4, 5; con "3, 1" su 4 pagine diventa 3, 4, 1, 2.
 */
export function listFromRange(list: PageList, pages: readonly number[]): PageList {
  const on = new Set(pages);
  const rest = list.order.filter((p) => !on.has(p));
  const order = [...pages];
  for (const p of [...rest].sort((a, b) => a - b)) {
    const before = Math.max(0, ...order.filter((q) => q < p));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, p);
  }
  return { order, off: new Set(rest) };
}

/** Toglie o rimette una pagina; l'ultima rimasta non si toglie */
export function togglePage(list: PageList, page: number): PageList {
  const off = new Set(list.off);
  if (off.has(page)) off.delete(page);
  else if (chosenPages(list).length > 1) off.add(page);
  else return list;
  return { order: list.order, off };
}

/** Sposta una pagina al posto `to` (da 0), entro la colonna */
export function movePage(list: PageList, page: number, to: number): PageList {
  const from = list.order.indexOf(page);
  const dest = Math.max(0, Math.min(list.order.length - 1, to));
  if (from < 0 || from === dest) return list;
  const order = [...list.order];
  order.splice(from, 1);
  order.splice(dest, 0, page);
  return { order, off: list.off };
}

/** La colonna con altre pagine in fondo (un file aggiunto), da stampare */
export const extendList = (list: PageList, total: number): PageList => ({
  order: [...list.order, ...all(total).slice(list.order.length)],
  off: list.off,
});
