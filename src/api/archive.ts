// Le scansioni salvate su questo Mac: i comandi di src-tauri/src/commands/archive.rs.
import { invoke } from "@tauri-apps/api/core";
import type { SaveFormat, ScanColor } from "./scan";

export interface ArchiveEntry {
  id: string;
  name: string;
  /** Nomi dei file nella cartella dell'archivio */
  files: string[];
  format: SaveFormat;
  pages: number;
  resolution: number;
  color: ScanColor;
  /** Millisecondi dal 1970 */
  createdAt: number;
  bytes: number;
}

export const listScans = () => invoke<ArchiveEntry[]>("list_scans");

/** Prima pagina in JPEG */
export const scanPreview = (id: string) => invoke<ArrayBuffer>("scan_preview", { id });

export const openScan = (id: string) => invoke<void>("open_scan", { id });

export const revealScan = (id: string) => invoke<void>("reveal_scan", { id });

export const deleteScan = (id: string) => invoke<void>("delete_scan", { id });

/** Dà un nome nuovo al documento (file e voce dell'elenco); restituisce la voce aggiornata */
export const renameDocument = (id: string, name: string) => invoke<ArchiveEntry>("rename_document", { id, name });
