// Comandi Rust esposti da src-tauri/src/lib.rs, con i loro tipi.
import { Channel, invoke } from "@tauri-apps/api/core";

export interface FoundPrinter {
  name: string;
  model: string | null;
  hostname: string;
  address: string;
  port: number;
  path: string;
  uuid: string | null;
  adminUrl: string | null;
  canScan: boolean;
}

/** Indirizzo di un servizio della stampante: IPP per lo stato, eSCL per lo scanner */
export interface Endpoint {
  host: string;
  port?: number | null;
  path?: string | null;
}
export type PrinterTarget = Endpoint;

export interface Reason {
  /** Parola chiave IPP senza suffisso, per esempio "media-empty" */
  keyword: string;
  severity: "report" | "warning" | "error" | "";
}

export interface Marker {
  name: string;
  kind: "black" | "color" | "other";
  colors: string[];
  /** 0–100, null se la stampante non lo sa */
  level: number | null;
  lowLevel: number | null;
}

export interface PrinterStatus {
  state: "idle" | "processing" | "stopped" | "unknown";
  reasons: Reason[];
  message: string | null;
  markers: Marker[];
  mediaReady: string[];
  defaultMedia: string | null;
  name: string | null;
  model: string | null;
  moreInfoUrl: string | null;
  uuid: string | null;
  uri: string;
  checkedAt: number;
}

export interface CommandError {
  kind:
    | "unreachable"
    | "protocol"
    | "discovery"
    | "invalid-address"
    | "internal"
    // scansione (escl.rs) e archivio (archive.rs)
    | "busy"
    | "feeder-empty"
    | "feeder"
    | "unsupported"
    | "cancelled"
    | "not-found"
    | "archive"
    // file salvato, elenco dell'archivio no: lo riprende la prossima lettura
    | "not-indexed"
    // pagine non salvate sul disco
    | "storage";
  message: string;
}

export function asCommandError(e: unknown): CommandError {
  if (e && typeof e === "object" && "message" in e && "kind" in e) {
    return e as CommandError;
  }
  return { kind: "internal", message: String(e) };
}

export const discoverPrinters = (timeoutMs = 4000) =>
  invoke<FoundPrinter[]>("discover_printers", { timeoutMs });

export const parsePrinterAddress = (input: string) =>
  invoke<PrinterTarget>("parse_printer_address", { input });

export const printerStatus = (target: PrinterTarget) =>
  invoke<PrinterStatus>("printer_status", { target });

// Scansione eSCL (src-tauri/src/escl.rs) e archivio (archive.rs)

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

export const findScanner = (printer: PrinterTarget, uuid: string | null) =>
  invoke<{ target: Endpoint }>("find_scanner", { printer, uuid });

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

export function startScan(
  target: Endpoint,
  request: { settings: ScanSettings; format: SaveFormat; name: string },
  onEvent: (e: ScanEvent) => void,
) {
  const channel = new Channel<ScanEvent>();
  channel.onmessage = onEvent;
  return invoke<ScanOutcome>("start_scan", { target, request, onEvent: channel });
}

export const cancelScan = () => invoke<void>("cancel_scan");

export const listScans = () => invoke<ArchiveEntry[]>("list_scans");

/** Prima pagina in JPEG */
export const scanPreview = (id: string) => invoke<ArrayBuffer>("scan_preview", { id });

export const openScan = (id: string) => invoke<void>("open_scan", { id });

export const revealScan = (id: string) => invoke<void>("reveal_scan", { id });

export const deleteScan = (id: string) => invoke<void>("delete_scan", { id });
