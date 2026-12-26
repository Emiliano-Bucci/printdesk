// Stato e stampa: i comandi di src-tauri/src/commands/printer.rs.
import { invoke } from "@tauri-apps/api/core";
import type { Endpoint, FoundPrinter } from "./core";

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
  /** Il numero della cartuccia, se la stampante lo dice: lo aggiunge useCartridges, IPP non ce l'ha */
  number?: string | null;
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

export const discoverPrinters = (timeoutMs = 4000) =>
  invoke<FoundPrinter[]>("discover_printers", { timeoutMs });

export const parsePrinterAddress = (input: string) =>
  invoke<Endpoint>("parse_printer_address", { input });

/** `manual`: chiesto dal pulsante Riprova, parte anche durante l'attesa (src-tauri/src/stall.rs) */
export const printerStatus = (target: Endpoint, manual = false) =>
  invoke<PrinterStatus>("printer_status", { target, manual });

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
  /** La stampante sa togliere i margini; con quali carte lo dice printerBorderless.
   *  Manca nelle capacità salvate da una versione precedente. */
  zeroMargins?: boolean;
  /** I margini di una stampa con i bordi. Mancano nelle capacità salvate da una versione precedente. */
  margins?: Margins;
}

/** In centesimi di millimetro, sul foglio in verticale */
export interface Margins {
  topHmm: number;
  bottomHmm: number;
  leftHmm: number;
  rightHmm: number;
}

/** Una carta che la stampante stampa senza bordi (mai buste e Legal) */
export interface BorderlessMedia {
  /** Parola chiave di Capabilities.media */
  keyword: string;
  widthHmm: number;
  heightHmm: number;
  /** I tipi di carta con cui si può; null: con tutti */
  mediaTypes: string[] | null;
}

/** Opzioni di una pagina (le copie sono giri ripetuti, non un'opzione IPP) */
export interface PrintOptions {
  widthHmm: number;
  heightHmm: number;
  mediaType: string;
  quality: Quality;
  color: boolean;
  jobName: string;
  /** Margini a zero: solo per le carte di printerBorderless */
  borderless: boolean;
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

/** Le carte senza bordi, dal database della stampante: una richiesta a parte,
 *  che può essere lenta, da fare solo quando la carta scelta lo rende utile */
export const printerBorderless = (target: Endpoint) =>
  invoke<BorderlessMedia[]>("printer_borderless", { target });

/** Spazio dell'intestazione di print_page: il massimo che la parte Rust accetta (jobs.rs) */
export const PAGE_HEADER_BYTES = 4096;

/**
 * Il corpo binario di print_page: 4 byte con la lunghezza dell'intestazione
 * (little endian), l'intestazione JSON, poi il JPEG. Così i megabyte della
 * pagina non passano per JSON.
 *
 * Il JPEG si copia qui quando la pagina è pronta. Se la stessa pagina riparte
 * subito (un tentativo con la stampante occupata, o le copie di una stampa di
 * una pagina sola) si riscrive solo l'intestazione, nel suo spazio fisso
 * riempito di spazi (JSON li ignora): il JPEG resta dov'è. Le copie di più
 * pagine si alternano, e ogni pagina si ricopia.
 */
export class FramedPage {
  private constructor(private readonly body: Uint8Array<ArrayBuffer>) {}

  static async from(jpeg: Blob): Promise<FramedPage> {
    const body = new Uint8Array(4 + PAGE_HEADER_BYTES + jpeg.size);
    new DataView(body.buffer).setUint32(0, PAGE_HEADER_BYTES, true);
    // Dal Blob direttamente al suo posto, senza un ArrayBuffer intermedio
    const reader = jpeg.stream().getReader();
    let at = 4 + PAGE_HEADER_BYTES;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      body.set(value, at);
      at += value.length;
    }
    return new FramedPage(body);
  }

  /** Il corpo con questa intestazione. Vale fino alla prossima chiamata. */
  frame(target: Endpoint, options: PrintOptions): ArrayBuffer {
    const slot = this.body.subarray(4, 4 + PAGE_HEADER_BYTES);
    const header = JSON.stringify({ target, options });
    const { read, written } = new TextEncoder().encodeInto(header, slot);
    if (read < header.length) throw new Error("L'intestazione della pagina è troppo lunga");
    slot.fill(0x20, written);
    return this.body.buffer;
  }
}

/** Manda una pagina come lavoro a sé; restituisce il numero del lavoro. */
export const printPage = (target: Endpoint, options: PrintOptions, page: FramedPage) =>
  invoke<number>("print_page", page.frame(target, options));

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
