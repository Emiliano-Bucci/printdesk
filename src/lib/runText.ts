// La stampa in corso in parole: per il blocco di stato e per la schermata Stampa.
import type { RunState, Sheet } from "./printRun";
import { pageLabel } from "./words";

export const BUSY_TEXT = "La stampante sta finendo un altro lavoro";

/** Perché la pagina aspetta, per la zona e i passi */
export function waitText(busy: RunState["busy"]): string {
  return busy === "not-accepting" ? "La stampante non accetta lavori in questo momento" : BUSY_TEXT;
}

/** "pagina 2 di 3", "pagina 2 di 3 · copia 1 di 2", "pagina bianca" */
export function sheetText(sheet: Sheet | null, rs: Pick<RunState, "pages" | "copies">): string {
  if (!sheet) return "";
  const page = sheet.page === null ? pageLabel(sheet) : `${pageLabel(sheet)} di ${rs.pages}`;
  return rs.copies > 1 ? `${page} · copia ${sheet.copy} di ${rs.copies}` : page;
}

export const pausedAt = (rs: RunState) => (rs.current ? `in pausa alla ${sheetText(rs.current, rs)}` : "in pausa prima di iniziare");
