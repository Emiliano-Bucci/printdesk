// Comandi Rust esposti da src-tauri/src/lib.rs, con i loro tipi.
import { invoke } from "@tauri-apps/api/core";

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

export interface PrinterTarget {
  host: string;
  port?: number | null;
  path?: string | null;
}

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
  kind: "unreachable" | "protocol" | "discovery" | "invalid-address" | "internal";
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
