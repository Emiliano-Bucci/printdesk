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

/** Porta e percorso quando l'indirizzo non li dice (endpoint.rs, Defaults) */
export interface EndpointDefaults {
  port: number;
  path: string;
}
export const IPP: EndpointDefaults = { port: 631, path: "ipp/print" };
export const ESCL: EndpointDefaults = { port: 8080, path: "eSCL" };

/**
 * Un IPv6 fe80:: o un indirizzo con la zona ("%en0"): senza l'interfaccia
 * non si raggiunge, e Rust lo rifiuta (endpoint.rs, BadAddress::LinkLocal).
 * Al suo posto si usa il nome .local.
 */
export function isLinkLocalHost(host: string): boolean {
  const bare = host.trim().replace(/^\[(.*)\]$/, "$1");
  return bare.includes("%") || (bare.includes(":") && /^fe[89ab]/i.test(bare));
}

/**
 * L'indirizzo in una forma sola, per confrontarlo: host minuscolo e senza
 * parentesi quadre, porta e percorso con i valori predefiniti, percorso senza
 * le barre ai lati. Così `{host, port: null}` scritto a mano e
 * `{host, port: 631, path: "ipp/print"}` trovato in rete sono uguali.
 */
export function endpointKey(e: Endpoint, defaults: EndpointDefaults = IPP): string {
  const host = e.host.trim().toLowerCase().replace(/^\[(.*)\]$/, "$1");
  const path = (e.path ?? defaults.path).replace(/^\/+|\/+$/g, "");
  return `${host}|${e.port ?? defaults.port}|${path}`;
}

export const sameEndpoint = (a: Endpoint, b: Endpoint, defaults: EndpointDefaults = IPP) =>
  endpointKey(a, defaults) === endpointKey(b, defaults);

/** L'indirizzo IPP di una stampante trovata in rete */
export const endpointOf = (f: FoundPrinter): Endpoint => ({ host: f.address, port: f.port, path: f.path });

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
  /**
   * In risparmio energetico (canale HP LEDM): IPP dice comunque "idle".
   * null = ancora da leggere (all'avvio): non vuol dire "no", vale quello
   * che si sapeva (vedi usePrinterStatus)
   */
  powerSave: boolean | null;
  checkedAt: number;
}

export interface CommandError {
  kind:
    | "unreachable"
    | "protocol"
    | "discovery"
    | "invalid-address"
    | "internal"
    // stampa (ipp.rs, jobs.rs)
    | "invalid-request"
    | "rejected"
    /** La stampante sta finendo un altro lavoro, o lo scanner è occupato */
    | "busy"
    /** La stampante non accetta lavori (ferma, in pausa) */
    | "not-accepting"
    /** La connessione non si è aperta: la richiesta non è partita */
    | "not-connected"
    /** Accesa (lo scanner risponde) ma la stampa no: l'app aspetta prima di riprovare */
    | "stalled"
    /** Stampa e scansione si escludono: c'è l'altra in corso (activity.rs) */
    | "printing"
    | "scanning"
    /** Nessuno segue più la stampa, ma la stampante può star finendo l'ultima pagina */
    | "finishing"
    // scansione (escl.rs) e archivio (archive.rs)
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
  /** La stampa non risponde: l'app non la interroga per questi millisecondi */
  retryInMs?: number;
}

export function asCommandError(e: unknown): CommandError {
  if (e && typeof e === "object" && "message" in e && "kind" in e) {
    return e as CommandError;
  }
  return { kind: "internal", message: e instanceof Error ? e.message : String(e) };
}

export const discoverPrinters = (timeoutMs = 4000) =>
  invoke<FoundPrinter[]>("discover_printers", { timeoutMs });

export const parsePrinterAddress = (input: string) =>
  invoke<Endpoint>("parse_printer_address", { input });

/** `manual`: chiesto dal pulsante Riprova, parte anche durante l'attesa (src-tauri/src/stall.rs) */
export const printerStatus = (target: Endpoint, manual = false) =>
  invoke<PrinterStatus>("printer_status", { target, manual });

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
export interface MediaSize {
  /** Nome IPP, per esempio "iso_a4_210x297mm" */
  keyword: string;
  /** Centesimi di millimetro */
  widthHmm: number;
  heightHmm: number;
}

export type Quality = "draft" | "normal" | "high";

/** Quello che la stampante dichiara di saper fare */
export interface Capabilities {
  jpeg: boolean;
  media: MediaSize[];
  defaultMedia: string | null;
  /** Parole chiave IPP valide, così come la stampante le dichiara */
  mediaTypes: string[];
  defaultMediaType: string | null;
  qualities: Quality[];
  defaultQuality: Quality | null;
  color: boolean;
  monochrome: boolean;
}

/** Opzioni di una pagina (le copie sono giri ripetuti, non un'opzione IPP) */
export interface PrintOptions {
  widthHmm: number;
  heightHmm: number;
  mediaType: string;
  quality: Quality;
  color: boolean;
  jobName: string;
}

export interface JobStatus {
  state: "pending" | "held" | "processing" | "stopped" | "canceled" | "aborted" | "completed" | "gone" | "unknown";
  message: string | null;
  finished: boolean;
  /** job-state-reasons, senza "none" (per esempio "job-canceled-by-user") */
  reasons: string[];
}

export const printerCapabilities = (target: Endpoint) =>
  invoke<Capabilities>("printer_capabilities", { target });

/**
 * Corpo binario di print_page: 4 byte con la lunghezza dell'intestazione
 * (little endian), l'intestazione JSON, poi il JPEG. Così i megabyte della
 * pagina non passano per JSON, e il JPEG si copia una volta sola.
 */
export function framePage(target: Endpoint, options: PrintOptions, jpeg: Blob): Promise<ArrayBuffer> {
  const header = new TextEncoder().encode(JSON.stringify({ target, options }));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, header.length, true);
  return new Blob([length, header, jpeg]).arrayBuffer();
}

/** Manda una pagina come lavoro a sé; restituisce il numero del lavoro. */
export const printPage = async (target: Endpoint, options: PrintOptions, jpeg: Blob) =>
  invoke<number>("print_page", await framePage(target, options, jpeg));

export const printJobStatus = (target: Endpoint, jobId: number) =>
  invoke<JobStatus>("print_job_status", { target, jobId });

export const cancelPrintJob = (target: Endpoint, jobId: number, manual = false) =>
  invoke<void>("cancel_print_job", { target, jobId, manual });

/**
 * Il lavoro con questo nome fra quelli mandati da PrintDesk, o null se la
 * stampante non ce l'ha: serve quando una pagina è partita ma la risposta
 * della stampante non è arrivata.
 */
export const findPrintJob = (target: Endpoint, jobName: string) =>
  invoke<number | null>("find_print_job", { target, jobName });
