// Scansione eSCL: i comandi di src-tauri/src/commands/scan.rs.
import { Channel, invoke } from "@tauri-apps/api/core";
import type { ArchiveEntry } from "./archive";
import type { Endpoint } from "./core";

export interface InputCaps {
  /** "RGB24", "Grayscale8"… */
  colorModes: string[];
  /** Risoluzioni (dpi) uguali in orizzontale e in verticale, crescenti */
  resolutions: number[];
}

export interface ScannerCapabilities {
  platen: InputCaps | null;
  adf: InputCaps | null;
}

/** Stato dell'alimentatore, già tradotto dall'AdfState di eSCL */
export type AdfKind = "loaded" | "empty" | "processing" | "jam" | "mispick" | "multipick" | "hatch-open" | "other";

export type ScanSource = "platen" | "feeder";
export type ScanColor = "color" | "gray";
export type SaveFormat = "pdf" | "jpeg";

export interface ScanSettings {
  source: ScanSource;
  resolution: number;
  color: ScanColor;
}

export type ScanEvent =
  | { event: "started" }
  | { event: "scanning"; page: number }
  | { event: "pageReceived"; page: number; bytes: number }
  | { event: "saving" };

export const findScanner = (printer: Endpoint) =>
  invoke<{ target: Endpoint }>("find_scanner", { printer });

export const scannerCapabilities = (target: Endpoint) =>
  invoke<ScannerCapabilities>("scanner_capabilities", { target });

/** Dello stato dello scanner serve solo l'alimentatore (Rust manda anche `state`) */
export const scannerStatus = (target: Endpoint) => invoke<{ adf: AdfKind | null }>("scanner_status", { target });

/** Esito di una scansione salvata. `incomplete`: l'alimentatore si è fermato
 *  a metà, ma le pagine arrivate sono nell'archivio (`reason` già tradotto). */
export interface ScanOutcome {
  entry: ArchiveEntry;
  incomplete: { pages: number; reason: string } | null;
}

/** Dove restano le pagine: nell'archivio, o in una scansione temporanea
 *  (fuori dall'elenco, JPEG) che read_document legge una volta sola */
export type ScanKeep = "archive" | "temp";

export function startScan(
  target: Endpoint,
  request: { settings: ScanSettings; format: SaveFormat; name: string; keep?: ScanKeep },
  onEvent: (e: ScanEvent) => void,
) {
  const channel = new Channel<ScanEvent>();
  channel.onmessage = onEvent;
  // Senza `keep` start_scan archivia (default lato Rust): la richiesta resta
  // quella di sempre per le scansioni normali, `keep` va solo se scelto
  return invoke<ScanOutcome>("start_scan", { target, request, onEvent: channel });
}

export const cancelScan = () => invoke<void>("cancel_scan");

