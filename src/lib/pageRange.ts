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
