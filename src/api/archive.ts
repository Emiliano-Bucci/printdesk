// I documenti salvati su questo Mac, scansioni e stampe: i comandi di
// src-tauri/src/commands/archive.rs.
import { invoke } from "@tauri-apps/api/core";
import type { Composition } from "../lib/composition";
import { asCommandError } from "./core";
import type { SaveFormat, ScanColor } from "./scan";

/** Una scansione, la copia di una stampa (archive/prints.rs) o un foglio composto (archive/compositions.rs) */
export type DocumentKind = "scan" | "print" | "composition";

export interface ArchiveEntry {
  id: string;
  name: string;
  /** Nomi dei file nella cartella dell'archivio */
  files: string[];
  format: SaveFormat;
  pages: number;
  resolution: number;
  color: ScanColor;
  /** Millisecondi dal 1970; per una composizione, l'ultimo salvataggio */
  createdAt: number;
  bytes: number;
  /** La parte Rust lo manda sempre; assente vale "scan" (le voci di prima) */
  kind?: DocumentKind;
  /** Per una stampa, le copie stampate; assente vale 1 */
  copies?: number;
}

/** Solo le scansioni */
export const listScans = () => invoke<ArchiveEntry[]>("list_scans");

/** Tutti i documenti, dal più recente */
export const listDocuments = () => invoke<ArchiveEntry[]>("list_documents");

/** Lo spazio occupato dalle copie delle stampe (archive_usage) */
export interface ArchiveUsage {
  bytes: number;
  /** Quante stampe sono salvate */
  prints: number;
}

/** Quanto occupano le copie delle stampe */
export const archiveUsage = () => invoke<ArchiveUsage>("archive_usage");

/** Le stampe tolte da prune_prints, e quanti byte occupavano */
export interface PruneResult {
  removed: number;
  bytes: number;
}

/** Toglie le copie delle stampe salvate più di `olderThanDays` giorni fa; le scansioni restano */
export const prunePrints = (olderThanDays: number) => invoke<PruneResult>("prune_prints", { olderThanDays });

/** Il file stampato più grande che l'archivio tiene (MAX_FILE di archive/prints.rs) */
export const MAX_ARCHIVED_FILE_BYTES = 100 * 1024 * 1024;

/** Copia i byte di un Blob al loro posto nel corpo, senza un ArrayBuffer intermedio */
async function copyInto(blob: Blob, body: Uint8Array, at: number): Promise<number> {
  const reader = blob.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return at;
    body.set(value, at);
    at += value.length;
  }
}

/**
 * Archivia una stampa riuscita: la busta binaria di archive/prints.rs, cioè
 * 4 byte con la lunghezza dell'intestazione (u32 little endian),
 * l'intestazione JSON `{ name, fileName, settings, fileBytes,
 * thumbnailBytes }`, i byte del file e quelli della miniatura JPEG.
 * Restituisce la voce salvata.
 */
export async function archivePrint(print: { name: string; file: File; settings: object; thumbnail: Blob }): Promise<ArchiveEntry> {
  const { name, file, settings, thumbnail } = print;
  if (file.size > MAX_ARCHIVED_FILE_BYTES) {
    throw new Error("il file è troppo grande per l'archivio");
  }
  const header = new TextEncoder().encode(
    JSON.stringify({ name, fileName: file.name, settings, fileBytes: file.size, thumbnailBytes: thumbnail.size }),
  );
  const body = new Uint8Array(4 + header.length + file.size + thumbnail.size);
  new DataView(body.buffer).setUint32(0, header.length, true);
  body.set(header, 4);
  const end = await copyInto(thumbnail, body, await copyInto(file, body, 4 + header.length));
  // Il file è cambiato mentre lo si leggeva: le lunghezze non tornerebbero
  if (end !== body.length) throw new Error("il file è cambiato durante la copia");
  return invoke<ArchiveEntry>("archive_print", body.buffer);
}

/** Le pagine che save_pages accetta in un documento (MAX_PAGES di archive/pages.rs) */
export const MAX_SAVED_PAGES = 40;

/**
 * Una busta binaria: 4 byte con la lunghezza dell'intestazione (u32 little
 * endian), l'intestazione JSON, poi i byte delle parti nell'ordine.
 */
async function envelope(header: object, parts: readonly Blob[], changed: string): Promise<ArrayBuffer> {
  const head = new TextEncoder().encode(JSON.stringify(header));
  const body = new Uint8Array(4 + head.length + parts.reduce((n, p) => n + p.size, 0));
  new DataView(body.buffer).setUint32(0, head.length, true);
  body.set(head, 4);
  let at = 4 + head.length;
  for (const part of parts) at = await copyInto(part, body, at);
  if (at !== body.length) throw new Error(changed);
  return body.buffer;
}

/** La busta di archive/pages.rs: nell'intestazione, `pages` è la lunghezza di ogni pagina */
export const pagesEnvelope = (header: object, pages: readonly Blob[]) =>
  envelope({ ...header, pages: pages.map((p) => p.size) }, pages, "una pagina è cambiata durante la copia");

/**
 * Salva pagine JPEG come documento nuovo, in elenco come scansione: un PDF, o
 * con `format` "jpeg" un JPEG per pagina. La busta di pagesEnvelope con
 * l'intestazione `{ name, dpi, format, pages }`. Restituisce la voce salvata.
 */
export async function savePages(name: string, dpi: number, pages: readonly Blob[], format: SaveFormat = "pdf"): Promise<ArchiveEntry> {
  return invoke<ArchiveEntry>("save_pages", await pagesEnvelope({ name, dpi, format }, pages));
}

/**
 * Sostituisce le pagine di una scansione dell'archivio con queste pagine
 * JPEG: la voce tiene id, nome, data e formato. La busta di pagesEnvelope con
 * l'intestazione `{ id, dpi, pages }`. Restituisce la voce aggiornata.
 */
export async function replacePages(id: string, dpi: number, pages: readonly Blob[]): Promise<ArchiveEntry> {
  return invoke<ArchiveEntry>("replace_pages", await pagesEnvelope({ id, dpi }, pages));
}

/** Il testo di impostazioni.json di una stampa, così come salvato (errore `not-print` per una scansione) */
export const printSettings = (id: string) => invoke<string>("print_settings", { id });

/** Apre una busta (vedi `envelope`): l'intestazione, e dove cominciano i byte. Lancia `incomplete` se è tagliata */
function openEnvelope(body: ArrayBuffer, incomplete: string): { header: unknown; at: number } {
  const length = body.byteLength < 4 ? Infinity : new DataView(body).getUint32(0, true);
  if (length > body.byteLength - 4) throw new Error(incomplete);
  return { header: JSON.parse(new TextDecoder().decode(new Uint8Array(body, 4, length))), at: 4 + length };
}

/** I tipi di file che l'archivio tiene per una stampa (mime di archive/prints.rs) */
const ARCHIVED_TYPES = ["application/pdf", "image/jpeg"];

/**
 * Apre la busta di `document_file`: 4 byte con la lunghezza
 * dell'intestazione (u32 little endian), l'intestazione JSON
 * `{ fileName, mime }`, i byte del file. Lancia un errore se non torna.
 */
export function unframeDocumentFile(body: ArrayBuffer): File {
  const { header, at } = openEnvelope(body, "la copia del file è incompleta");
  const { fileName, mime } = (typeof header === "object" && header !== null ? header : {}) as Record<string, unknown>;
  if (typeof fileName !== "string" || !fileName || typeof mime !== "string" || !ARCHIVED_TYPES.includes(mime)) {
    throw new Error("la copia del file non dice cos'è");
  }
  return new File([body.slice(at)], fileName, { type: mime });
}

/** La copia salvata di una stampa, come File con il suo nome e tipo (errore `not-print` per una scansione) */
export const documentFile = async (id: string) => unframeDocumentFile(await invoke<ArrayBuffer>("document_file", { id }));

/** I file di un documento dell'archivio, con il suo nome (read_document) */
export interface DocumentFiles {
  name: string;
  files: File[];
}

/**
 * Apre la busta di `read_document` (archive/pages.rs): 4 byte con la
 * lunghezza dell'intestazione (u32 little endian), l'intestazione JSON
 * `{ name, files: [{ fileName, mime, bytes }] }`, poi i byte di ogni file
 * nell'ordine. Lancia un errore se non torna.
 *
 * `incoming`: la stessa busta di take_opened_documents (incoming.rs), dove
 * zero file vuol dire coda vuota e il tipo è quello dell'estensione del file
 * arrivato, qualunque sia: l'editor dice se si apre.
 */
export function unframeDocument(body: ArrayBuffer, { incoming = false }: { incoming?: boolean } = {}): DocumentFiles {
  const cut = "i file del documento sono incompleti";
  const incomplete = () => new Error(cut);
  const { header, at: start } = openEnvelope(body, cut);
  const { name, files } = (typeof header === "object" && header !== null ? header : {}) as Record<string, unknown>;
  if (typeof name !== "string" || !Array.isArray(files) || (files.length === 0 && !incoming)) {
    throw new Error("i file del documento non dicono cosa sono");
  }
  let at = start;
  const out = files.map((f: unknown) => {
    const { fileName, mime, bytes } = (typeof f === "object" && f !== null ? f : {}) as Record<string, unknown>;
    if (typeof fileName !== "string" || !fileName || typeof mime !== "string" || (!incoming && !ARCHIVED_TYPES.includes(mime))) {
      throw new Error("i file del documento non dicono cosa sono");
    }
    if (typeof bytes !== "number" || !Number.isSafeInteger(bytes) || bytes < 0 || bytes > body.byteLength - at) throw incomplete();
    const file = new File([body.slice(at, at + bytes)], fileName, { type: mime });
    at += bytes;
    return file;
  });
  if (at !== body.byteLength) throw incomplete();
  return { name, files: out };
}

/** I file di un documento dell'archivio, da aprire nell'editor (errore `not-found` se non ci sono più) */
export const readDocument = async (id: string) => unframeDocument(await invoke<ArrayBuffer>("read_document", { id }));

/** Un file da cui vengono elementi di una composizione: `id` è il `source` degli elementi */
export interface CompositionSource {
  id: string;
  file: File;
}

export interface CompositionDraft {
  /** Assente la prima volta */
  id?: string;
  name: string;
  composition: Composition;
  sources: readonly CompositionSource[];
  /** Il primo foglio, in JPEG */
  thumbnail: Blob;
}

/**
 * Salva una composizione nuova, o di nuovo quella con quell'`id`: i file in
 * `saved` sono già nell'archivio e non viaggiano di nuovo (se uno non c'è più
 * si rimanda tutto), quelli che non sono più in `sources` si cancellano. Il
 * nome vale solo la prima volta. La busta è quella di
 * archive/compositions.rs. Restituisce la voce salvata.
 *
 * Una chiamata alla volta: vale quella che finisce per ultima, non quella
 * partita per ultima.
 */
export async function saveComposition(draft: CompositionDraft, saved: ReadonlySet<string> = new Set()): Promise<ArchiveEntry> {
  const { id, name, composition, sources, thumbnail } = draft;
  const fresh = sources.filter((s) => !saved.has(s.id));
  const header = {
    id,
    name,
    composition,
    sources: sources.map((s) => (saved.has(s.id) ? { id: s.id } : { id: s.id, fileName: s.file.name, bytes: s.file.size })),
    thumbnailBytes: thumbnail.size,
  };
  const body = await envelope(header, [...fresh.map((s) => s.file), thumbnail], "un file è cambiato durante la copia");
  try {
    return await invoke<ArchiveEntry>("save_composition", body);
  } catch (e) {
    if (saved.size > 0 && asCommandError(e).kind === "missing-source") return saveComposition(draft);
    throw e;
  }
}

/** Una composizione riaperta */
export interface SavedComposition {
  name: string;
  composition: Composition;
  sources: CompositionSource[];
}

/**
 * Riapre una composizione con i suoi file (errore `not-found` se non c'è
 * più). La forma dei dati la controlla archive/compositions.rs.
 */
export async function readComposition(id: string): Promise<SavedComposition> {
  const body = await invoke<ArrayBuffer>("read_composition", { id });
  const cut = "la composizione è incompleta";
  const opened = openEnvelope(body, cut);
  const header = opened.header as {
    name: string;
    composition: Composition;
    sources: { id: string; fileName: string; mime: string; bytes: number }[];
  };
  let at = opened.at;
  const sources = header.sources.map(({ id, fileName, mime, bytes }) => {
    const file = new File([body.slice(at, at + bytes)], fileName, { type: mime });
    at += bytes;
    return { id, file };
  });
  if (at !== body.byteLength) throw new Error(cut);
  return { name: header.name, composition: header.composition, sources };
}

/** Prima pagina in JPEG */
export const scanPreview = (id: string) => invoke<ArrayBuffer>("scan_preview", { id });

export const openScan = (id: string) => invoke<void>("open_scan", { id });

export const revealScan = (id: string) => invoke<void>("reveal_scan", { id });

export const deleteScan = (id: string) => invoke<void>("delete_scan", { id });

/** Sposta il documento nel Cestino del Mac (file della scansione, o cartella della stampa o della composizione) e lo toglie dall'elenco */
export const trashDocument = (id: string) => invoke<void>("trash_document", { id });

/** Dà un nome nuovo al documento (file e voce dell'elenco); restituisce la voce aggiornata */
export const renameDocument = (id: string, name: string) => invoke<ArchiveEntry>("rename_document", { id, name });
