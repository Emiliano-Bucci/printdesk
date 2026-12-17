// Quello che si manda al Mac fuori dall'archivio: il documento dell'editor
// salvato dove l'utente sceglie, e il pannello di condivisione. I comandi di
// src-tauri/src/commands/archive.rs (export_document) e commands/mac.rs.
import { invoke } from "@tauri-apps/api/core";
import { pagesEnvelope } from "./archive";
import type { SaveFormat } from "./scan";

/** Il documento salvato fuori dall'archivio: i percorsi scritti e il nome della loro cartella */
export interface Exported {
  files: string[];
  folder: string;
}

/** Il rettangolo del pulsante Condividi, in pixel CSS della finestra: il pannello del Mac si apre lì sopra */
export interface ShareAnchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Il documento da mandare fuori: le pagine JPEG nell'ordine, oppure una sola
 * parte con il PDF di partenza così com'è (solo con `format` "pdf").
 */
export interface OutDocument {
  name: string;
  format: SaveFormat;
  dpi: number;
  parts: readonly Blob[];
}

/** Il rettangolo di un elemento nella finestra, in pixel CSS */
export function anchorOf(el: Element): ShareAnchor {
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}

/**
 * Salva il documento dove l'utente sceglie nella finestra Salva di sistema,
 * che apre Rust: la busta di save_pages con l'intestazione `{ name, format,
 * dpi, pages }`. null se la finestra si chiude senza scegliere.
 */
export async function exportDocument({ name, format, dpi, parts }: OutDocument): Promise<Exported | null> {
  return invoke<Exported | null>("export_document", await pagesEnvelope({ name, format, dpi }, parts));
}

/**
 * Apre il pannello di condivisione del Mac sul documento, sopra `anchor`: la
 * busta di exportDocument con `anchor` nell'intestazione. Torna quando il
 * pannello è aperto.
 */
export async function shareDocument({ name, format, dpi, parts }: OutDocument, anchor: ShareAnchor): Promise<void> {
  return invoke<void>("share_document", await pagesEnvelope({ name, format, dpi, anchor }, parts));
}

/** Apre il pannello di condivisione del Mac sui file di un documento dell'archivio, così come sono */
export const shareArchived = (id: string, anchor: ShareAnchor) => invoke<void>("share_archived", { id, anchor });
