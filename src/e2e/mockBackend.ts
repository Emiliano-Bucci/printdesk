// Finto backend per le prove e2e: risponde ai comandi Tauri al posto della
// parte Rust, secondo lo scenario scelto dal test. Si carica solo in
// `vite --mode e2e` (vedi main.tsx) e non entra nel build di produzione.
//
// Il test sceglie lo scenario prima dell'avvio con `window.__E2E_SCENARIO__`
// (page.addInitScript) e lo cambia durante la prova con `window.__e2e`.
import { emit } from "@tauri-apps/api/event";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type {
  ArchiveEntry,
  CommandError,
  Endpoint,
  JobStatus,
  MaintenanceCommand,
  PrinterStatus,
  PrintOptions,
  SaveFormat,
  ScanEvent,
  ScanOutcome,
  ScanSettings,
} from "../api";
import { isValidDocumentName } from "../lib/documents";
import { readImageSize } from "../lib/imageSize";
import { skipMotion } from "../lib/motion";
// L'anteprima che archive.rs ricava dalla prima pagina: un JPEG vero
import previewUrl from "./scan-preview.jpg";
import {
  CAPABILITIES,
  DETAILS,
  isScenario,
  SCANNER,
  SCANNER_CAPABILITIES,
  SCENARIOS,
  type Scenario,
  type ScenarioName,
} from "./scenarios";

/** Una pagina arrivata a print_page, già decodificata */
export interface SentPage {
  jobId: number;
  jobName: string;
  /** L'indirizzo a cui è andata */
  host: string;
  options: PrintOptions;
  /** Misure lette dal marcatore SOF del JPEG */
  width: number;
  height: number;
  bytes: number;
}

/** Una busta di save_pages letta: nome, risoluzione e le pagine JPEG nell'ordine */
export interface SavedPages {
  name: string;
  dpi: number;
  /** Misure lette dal marcatore SOF di ogni JPEG, e la sua lunghezza */
  pages: { width: number; height: number; bytes: number }[];
  /** Il `format` dell'intestazione così com'è arrivato: assente se l'interfaccia non l'ha mandato (vale `pdf`) */
  format?: SaveFormat;
}

/** Una composizione sul "disco": i dati così come arrivati e i suoi file */
export interface StoredComposition {
  composition: { sheets: { elements: { source?: string }[] }[] };
  sources: { id: string; fileName: string; mime: string; data: Uint8Array }[];
}

/** Una busta di replace_pages letta: l'id della scansione, la risoluzione e le pagine JPEG nell'ordine */
export interface ReplacedPages {
  id: string;
  dpi: number;
  /** Misure lette dal marcatore SOF di ogni JPEG, e la sua lunghezza */
  pages: { width: number; height: number; bytes: number }[];
}

/**
 * Una parte della busta di export_document e share_document: una pagina JPEG
 * (con le misure lette dal marcatore SOF) o il PDF di partenza così com'è.
 */
export interface ExportedPart {
  kind: "jpeg" | "pdf";
  /** La lunghezza della parte */
  bytes: number;
  /** Solo per un JPEG */
  width?: number;
  height?: number;
  /** Solo per un PDF: i suoi byte in base64, per confrontarli con il file di partenza */
  data?: string;
}

/**
 * Una busta di export_document letta (come Archive::export_target di
 * archive/pages.rs): l'intestazione `{ name, format, dpi, pages }` e le parti
 * nell'ordine. Per share_document c'è anche `anchor`, il rettangolo del
 * pulsante in pixel CSS.
 */
export interface ExportedDocument {
  name: string;
  /** Il `format` dell'intestazione così com'è arrivato */
  format: SaveFormat;
  dpi: number;
  pages: ExportedPart[];
}

/** Il rettangolo del pulsante Condividi, in pixel CSS della finestra (share::Anchor) */
export interface ShareAnchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Una condivisione chiesta: il documento dell'editor (share_document) o un documento di Documenti (share_archived) */
export type SharedDocument =
  | ({ cmd: "share_document"; anchor: ShareAnchor } & ExportedDocument)
  | { cmd: "share_archived"; id: string; anchor: ShareAnchor };

export interface Call {
  cmd: string;
  at: number;
  /** Argomenti JSON; per print_page solo la lunghezza del corpo */
  args: unknown;
  /** Quando il comando ha finito (risposto o fallito): manca finché è in corso */
  doneAt?: number;
}

interface Job {
  id: number;
  name: string;
  polls: number;
  state: JobStatus["state"];
}

/**
 * Un guasto su un invio, contato dal primo print_page della prova: la
 * stampante occupata, una pagina rifiutata, o accettata e poi senza risposta.
 */
export interface SendFault {
  /** Il numero dell'invio (1 = il primo print_page) */
  send: number;
  error: CommandError;
  /** Il lavoro nasce lo stesso: la risposta si è persa per strada */
  accepted?: boolean;
}

export interface E2EControl {
  setScenario: (name: ScenarioName) => void;
  /**
   * Con true i lavori di stampa restano fermi dove sono, e la scansione resta
   * sulla pagina che sta leggendo: per guardare uno stato intermedio
   */
  hold: (on: boolean) => void;
  /** La finestra è a schermo intero: come in tao, cambia prima dell'evento di ridimensionamento */
  fullscreen?: boolean;
  /** Guasti sugli invii, vedi SendFault */
  faults: SendFault[];
  /** Pagine (per numero d'invio riuscito) che la stampante interrompe: job-state aborted */
  abortPages: number[];
  /** Con true la lettura del lavoro non ha risposta, mentre lo stato della stampante sì */
  jobStatusDown: boolean;
  /** Con true la stampa senza risposta aspetta dieci volte di più prima di arrendersi (STATUS_GIVE_UP_MS) */
  slowGiveUp: boolean;
  /**
   * Con true lo scanner è preso, come da una scansione che l'interfaccia non
   * vede: print_page risponde "scanning". Dall'interfaccia non si arriva a quel
   * rifiuto, perché durante una scansione Stampa è spento.
   */
  holdScanner: (on: boolean) => void;
  /** Invecchia di `ms` quello che tiene la stampa in corso (activity.rs), come `Activity::age` */
  ageActivity: (ms: number) => void;
  calls: Call[];
  pages: SentPage[];
  /** Con true i JPEG arrivati a print_page restano in `jpegs`, nell'ordine di `pages`: per guardarne il contenuto */
  keepJpegs: boolean;
  jpegs: Uint8Array[];
  canceled: number[];
  /**
   * Pagine inviate mentre il lavoro della precedente non era ancora finito:
   * la stampante ne accetta una per volta, quindi deve restare vuoto.
   */
  overlaps: string[];
  /** Comandi sconosciuti: un test che li trova fallisce */
  unknown: string[];
  /** L'archivio sul "disco", dalla più recente: start_scan e archive_print aggiungono, delete_scan toglie, rename_document rinomina */
  archive: ArchiveEntry[];
  /** Le stampe archiviate: per id, il testo di impostazioni.json e la copia del file */
  prints: Record<string, { settings: string; fileName: string; mime: string; file: Uint8Array }>;
  /** Le composizioni salvate, per id (save_composition) */
  compositions: Record<string, StoredComposition>;
  /** Con un errore, save_composition fallisce così e la versione di prima resta */
  compositionError: CommandError | null;
  /** Con un errore, archive_print fallisce così (lo spazio finito sul disco) */
  archivePrintError: CommandError | null;
  /** I documenti salvati con save_pages, nell'ordine: la busta letta, con le misure di ogni pagina */
  savedPages: SavedPages[];
  /** Con un errore, save_pages fallisce così (lo spazio finito sul disco) */
  savePagesError: CommandError | null;
  /** Le sostituzioni riuscite di replace_pages, nell'ordine: la busta letta, con le misure di ogni pagina */
  replacedPages: ReplacedPages[];
  /** Con un errore, replace_pages fallisce così e la scansione resta com'era */
  replacePagesError: CommandError | null;
  /**
   * La finestra Salva di sistema finta di export_document: il percorso che
   * "sceglie" l'utente, o null se la chiude senza scegliere (export_document
   * risponde null). Senza valore: `/Users/prova/Scrivania/<name>.pdf` o `.jpg`.
   */
  saveDialog?: string | null;
  /** Con un errore, export_document fallisce così dopo la scelta nella finestra (il disco pieno) */
  exportError: CommandError | null;
  /** Le buste ricevute da export_document, nell'ordine (anche quelle con la finestra chiusa senza scegliere) */
  exported: ExportedDocument[];
  /** Le condivisioni chieste (share_document e share_archived), nell'ordine: nessun pannello vero */
  shared: SharedDocument[];
  /** Con un errore, share_document e share_archived falliscono così */
  shareError: CommandError | null;
  /** Con un errore, start_scan legge le pagine ma il salvataggio nell'archivio fallisce così (lo spazio finito sul disco) */
  scanSaveError: CommandError | null;
  /** Le scansioni partite, con le impostazioni ricevute */
  scans: { settings: ScanSettings; format: SaveFormat; name: string }[];
  /**
   * Le scansioni temporanee (start_scan con keep "temp", archive/temp.rs) non
   * ancora lette, per id `temp-…`: fuori dall'archivio, read_document le legge
   * una volta sola e poi le toglie
   */
  tempScans: Record<string, ArchiveEntry>;
  /**
   * Le immagini JPEG che danno le prossime scansioni temporanee, una per pagina; finite queste, l'anteprima di sempre
   */
  tempScanImages: Uint8Array[];
  /**
   * Le ricerche dello scanner ancora senza risposta (find_scanner e
   * scanner_capabilities): `settle` di e2e/fixtures.ts le aspetta, perché
   * finita la ricerca l'interfaccia cambia (il foglio Fotocopia accende
   * "Fai N copie", la modalità scansione "Scansiona")
   */
  scannerSearches: number;
  /** Gli avanzamenti mandati sul Channel di start_scan, nell'ordine */
  scanEvents: ScanEvent[];
  /**
   * Quando è partito ogni avanzamento di `scanEvents` (stesso indice), con
   * Date.now() della pagina: con `page.clock` della prova, l'ora finta
   */
  scanEventsAt: number[];
  /** id passati a open_scan, reveal_scan e delete_scan */
  opened: string[];
  revealed: string[];
  deleted: string[];
  /** id spostati nel Cestino del Mac da trash_document (T18), nell'ordine */
  trashed: string[];
  /** Con un errore, trash_document fallisce così e il documento resta nell'archivio */
  trashError: CommandError | null;
  /** id delle scansioni la cui anteprima non si legge (scan_preview risponde con un errore) */
  brokenPreviews: string[];
  /** id delle stampe il cui impostazioni.json non si legge (print_settings risponde con un errore) */
  brokenPrintSettings: string[];
  /** id delle stampe la cui copia del file non si legge (document_file risponde con un errore) */
  brokenDocumentFiles: string[];
  /** Quanto document_file tiene in attesa prima di rispondere (di solito 0): una stampa che si rilegge piano */
  documentFileDelayMs: number;
  /** id dei documenti i cui file non ci sono più, cancellati dal Finder: read_document risponde `not-found` */
  missingFiles: string[];
  /** I comandi di manutenzione partiti (run_maintenance) */
  maintenance: MaintenanceCommand[];
  /** Per quanto un comando partito tiene occupata la stampante (di solito 150 s, come la pulizia) */
  maintenanceBusyMs: number;
  /**
   * La coda dei file aperti dal Mac (incoming.rs): "Apri con" o "Stampa con
   * PrintDesk" li mette qui, take_opened_documents li prende tutti e la
   * svuota. Di partenza `window.__E2E_INCOMING__`: i file arrivati prima della
   * finestra.
   */
  incoming: IncomingFile[];
  /**
   * Come RunEvent::Opened di lib.rs: mette i file in coda e manda l'evento
   * `document-opened`, senza dati. Torna quando l'evento è partito.
   */
  deliver: (files: IncomingFile[]) => Promise<void>;
  /** Con un errore, take_opened_documents fallisce così e la coda resta com'è */
  takeOpenedError: CommandError | null;
  /**
   * «Stampa con PrintDesk» nel menu PDF (pdf_service.rs): `installed` è la
   * risposta di pdf_service_installed; con `error` install_pdf_service
   * fallisce così, altrimenti riesce e `installed` diventa true.
   */
  pdfService: { installed: boolean; error: CommandError | null };
  /** Con un errore, prune_prints fallisce così e non toglie niente (di partenza `pruneError` dello scenario) */
  pruneError: CommandError | null;
  /** Con un errore, archive_usage fallisce così (di partenza `usageError` dello scenario) */
  usageError: CommandError | null;
  /** Con true prune_prints resta in sospeso finché non torna false (di partenza `pruneHeld` dello scenario) */
  pruneHeld: boolean;
}

/** Un file nella coda di RunEvent::Opened: nome, tipo e byte in base64 (passano da Playwright) */
export interface IncomingFile {
  fileName: string;
  mime: string;
  base64: string;
}

/** L'evento che la parte Rust manda a ogni file aperto dal Mac (lib.rs) */
const DOCUMENT_OPENED_EVENT = "document-opened";

declare global {
  interface Window {
    /** I file già in coda all'avvio, arrivati prima della finestra (vedi `incoming`) */
    __E2E_INCOMING__?: IncomingFile[];
    __E2E_SCENARIO__?: string;
    /** Le animazioni dell'app (lib/motion.ts): spente, tranne in animazioni.spec.ts */
    __E2E_MOTION__?: boolean;
    __e2e: E2EControl;
  }
}

/** Ritardo finto di rete, perché l'interfaccia mostri davvero gli stati di attesa */
const LATENCY_MS = { discover: 400, status: 120, page: 250, job: 40 };

/** Tempi finti della scansione: preparazione, una pagina, salvataggio */
const SCAN_MS = { start: 250, page: 350, save: 250 };

/** Di quanto cresce la larghezza da una pagina temporanea alla successiva (tempPageJpeg) */
const TEMP_PAGE_STEP = 8;

/** Come FOLLOWED e LEASE di activity.rs */
const FOLLOWED_MS = 10_000;
const LEASE_MS = 30_000;

/** Byte di una pagina arrivata: diversi per pagina, plausibili per 300 dpi */
const pageBytes = (page: number) => 412_000 + page * 7_300;

/** Il lavoro nasce in coda; alla prima lettura esce, dalla seconda è finito */
const JOB_STEPS: JobStatus["state"][] = ["pending", "processing", "completed"];

/** Gli stati da cui un lavoro non si muove più */
const FINISHED: readonly JobStatus["state"][] = ["completed", "canceled", "aborted"];
const finished = (state: JobStatus["state"]) => FINISHED.includes(state);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const unreachable = (): CommandError => ({
  kind: "unreachable",
  message: "la stampante non risponde (operation timed out)",
});

const notFound = (): CommandError => ({ kind: "not-found", message: "scansione non trovata nell'archivio" });

interface TauriInternals {
  runCallback: (id: number, data: unknown) => void;
}

/**
 * Il lato Rust di un `Channel` di Tauri: nel finto backend arriva l'oggetto
 * Channel stesso, e i messaggi passano dalla sua callback con l'indice
 * d'ordine, come fa Tauri. Alla fine il messaggio `end`, come quando Rust
 * lascia il canale.
 */
function channelSender<T>(channel: unknown) {
  const id = (channel as { id?: unknown } | null)?.id;
  if (typeof id !== "number") throw new Error("start_scan vuole un Channel in onEvent");
  const internals = (window as unknown as { __TAURI_INTERNALS__: TauriInternals }).__TAURI_INTERNALS__;
  let index = 0;
  return {
    send: (message: T) => internals.runCallback(id, { index: index++, message }),
    end: () => internals.runCallback(id, { index: index++, end: true }),
  };
}

/** Un nome di file libero, come archive.rs: "Nome.pdf", poi "Nome (2).pdf" */
function scanFiles(archive: ArchiveEntry[], name: string, format: SaveFormat, pages: number): string[] {
  const taken = new Set(archive.flatMap((e) => e.files));
  for (let n = 1; ; n++) {
    const base = n === 1 ? name : `${name} (${n})`;
    const files =
      format === "pdf" ? [`${base}.pdf`] : Array.from({ length: pages }, (_, i) => `${base} – ${i + 1}.jpg`);
    if (!files.some((f) => taken.has(f))) return files;
  }
}

/**
 * Come rename_with in archive.rs: nome valido (le stesse regole), non già di
 * un altro documento né di un suo file, senza guardare le maiuscole; poi nome
 * e file nuovi. L'archivio cambia solo se va bene, con una voce nuova al posto
 * della vecchia.
 */
function renameEntry(archive: ArchiveEntry[], entry: ArchiveEntry, rawName: string): ArchiveEntry {
  const name = rawName.trim();
  if (!isValidDocumentName(name)) throw { kind: "invalid-name", message: "Nome non valido" } satisfies CommandError;
  const several = entry.files.length > 1;
  const files = entry.files.map((old, i) => {
    // Una composizione porta il suo nome solo nell'elenco
    if (entry.kind === "composition") return old;
    const ext = /\.pdf$/i.test(old) ? "pdf" : "jpg";
    // La copia di una stampa resta nella sua cartella stampe/<id>/
    const dir = old.slice(0, old.lastIndexOf("/") + 1);
    return several ? `${dir}${name} – ${i + 1}.${ext}` : `${dir}${name}.${ext}`;
  });
  const lower = name.toLowerCase();
  const targets = new Set(files.map((f) => f.toLowerCase()));
  const others = archive.filter((e) => e.id !== entry.id);
  if (others.some((e) => e.name.toLowerCase() === lower || e.files.some((f) => targets.has(f.toLowerCase())))) {
    throw { kind: "name-taken", message: "Esiste già un documento con questo nome" } satisfies CommandError;
  }
  const renamed = { ...entry, name, files };
  archive.splice(archive.indexOf(entry), 1, renamed);
  return renamed;
}

/** Come is_document_name di names.rs, con i suffissi " 2"… " 99" di archive/prints.rs */
function printNameFor(archive: ArchiveEntry[], name: string): string {
  const taken = new Set(archive.map((e) => e.name.toLowerCase()));
  for (let n = 1; n <= 99; n++) {
    const candidate = n === 1 ? name : `${name} ${n}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  throw { kind: "name-taken", message: "Esiste già un documento con questo nome" } satisfies CommandError;
}

/**
 * Gli errori dell'archivio delle stampe (`invalid-print`, `not-print`):
 * l'interfaccia non li distingue, e CommandError non li elenca
 */
const archiveError = (kind: "invalid-print" | "not-print" | "invalid-composition" | "is-composition", message: string) => ({ kind, message });
const invalidPrint = (why: string) => archiveError("invalid-print", `stampa non valida: ${why}`);

/**
 * Il corpo di archive_print, come parse() di archive/prints.rs: lunghezza,
 * intestazione JSON `{ name, fileName, settings, fileBytes, thumbnailBytes }`,
 * file (PDF o JPEG) e miniatura JPEG.
 */
function readPrint(body: ArrayBuffer) {
  const bytes = new Uint8Array(body);
  if (bytes.length < 4) throw invalidPrint("busta troppo corta");
  const headerLength = new DataView(body).getUint32(0, true);
  if (4 + headerLength > bytes.length) throw invalidPrint("intestazione troppo lunga");
  let header: { name?: unknown; fileName?: unknown; settings?: unknown; fileBytes?: unknown; thumbnailBytes?: unknown };
  try {
    header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + headerLength)));
  } catch {
    throw invalidPrint("intestazione non valida");
  }
  const { name, fileName, settings, fileBytes, thumbnailBytes } = header;
  if (typeof name !== "string" || typeof fileName !== "string" || typeof settings !== "object" || !settings || Array.isArray(settings)) {
    throw invalidPrint("intestazione non valida");
  }
  const fileStart = 4 + headerLength;
  const fileEnd = fileStart + Number(fileBytes);
  if (fileEnd + Number(thumbnailBytes) !== bytes.length) throw invalidPrint("lunghezze che non tornano");
  const file = bytes.subarray(fileStart, fileEnd);
  const thumbnail = bytes.subarray(fileEnd);
  const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8;
  if (!isJpeg(thumbnail)) throw invalidPrint("la miniatura non è un JPEG");
  const pdf = new TextDecoder().decode(file.subarray(0, 5)) === "%PDF-";
  if (!pdf && !isJpeg(file)) throw invalidPrint("il file non è un PDF o un JPEG");
  const record = settings as { pages?: unknown; settings?: { copies?: unknown; color?: unknown } };
  const copies = Number(record.settings?.copies);
  return {
    name: name.trim() || fileName.replace(/\.[^.]+$/, "") || "Stampa",
    settings: JSON.stringify(settings, null, 2),
    file,
    format: (pdf ? "pdf" : "jpeg") as SaveFormat,
    // Il PDF lo conta Rust; qui bastano le pagine del record
    pages: pdf && Number.isInteger(record.pages) ? Number(record.pages) : 1,
    copies: Number.isInteger(copies) && copies >= 1 ? copies : 1,
    color: (record.settings?.color === true ? "color" : "gray") as ArchiveEntry["color"],
  };
}

const invalidComposition = (why: string) => archiveError("invalid-composition", `composizione non valida: ${why}`);

const isComposition = () => archiveError("is-composition", "un foglio composto si apre solo in PrintDesk");

/** Il tipo di un file di una composizione dai primi byte, come extension() di archive/compositions.rs */
function sourceMime(data: Uint8Array): string {
  // I byte si confrontano come numeri: nel browser "latin1" è windows-1252, e 0x89 cambia
  const starts = (...bytes: number[]) => bytes.every((b, i) => data[i] === b);
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  const head = new TextDecoder("latin1").decode(data.subarray(0, 1024));
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return "image/webp";
  if (/^.{4}ftyp(hei[cxms]|hev[cx]|mif1|msf1)/s.test(head)) return "image/heic";
  if (head.includes("%PDF-")) return "application/pdf";
  throw invalidComposition("un file non è un PDF o una foto");
}

/**
 * Il corpo di save_composition, come parse() e resolve() di
 * archive/compositions.rs: un file senza `bytes` è quello già salvato in
 * `stored` con lo stesso id.
 */
function readSentComposition(body: ArrayBuffer, stored: Record<string, StoredComposition>) {
  const bytes = new Uint8Array(body);
  if (bytes.length < 4) throw invalidComposition("busta troppo corta");
  let at = 4 + new DataView(body).getUint32(0, true);
  if (at > bytes.length) throw invalidComposition("intestazione troppo lunga");
  let header: {
    id?: string;
    name: string;
    composition: StoredComposition["composition"];
    sources: { id: string; fileName?: string; bytes?: number }[];
    thumbnailBytes: number;
  };
  try {
    header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, at)));
  } catch {
    throw invalidComposition("intestazione non valida");
  }
  const { id, name, composition, thumbnailBytes } = header;
  const before = id === undefined ? undefined : stored[id];
  if (id !== undefined && !before) throw notFound();
  const sources = header.sources.map((s) => {
    if (s.bytes === undefined) {
      const kept = before?.sources.find((k) => k.id === s.id);
      if (!kept) throw { kind: "missing-source", message: "un file della composizione va salvato di nuovo" } satisfies CommandError;
      return kept;
    }
    const data = bytes.slice(at, at + s.bytes);
    at += s.bytes;
    return { id: s.id, fileName: s.fileName ?? "", mime: sourceMime(data), data };
  });
  if (at + thumbnailBytes !== bytes.length) throw invalidComposition("lunghezze che non tornano");
  if (bytes[at] !== 0xff || bytes[at + 1] !== 0xd8) throw invalidComposition("la miniatura non è un JPEG");
  const ids = new Set(sources.map((s) => s.id));
  if (ids.size !== sources.length) throw invalidComposition("un file è elencato due volte");
  if (sources.some((s) => !s.id || !s.fileName)) throw invalidComposition("elenco dei file non valido");
  if (!Array.isArray(composition?.sheets)) throw invalidComposition("dati non validi");
  if (!composition.sheets.length || composition.sheets.length > 100) throw invalidComposition("numero di fogli fuori dai limiti");
  if (composition.sheets.some((sheet) => sheet.elements.some((e) => e.source !== undefined && !ids.has(e.source)))) {
    throw invalidComposition("un elemento viene da un file che non c'è");
  }
  const size = sources.reduce((sum, s) => sum + s.data.length, thumbnailBytes);
  return { id, name, stored: { composition, sources }, size };
}

/**
 * Le stampe già nell'archivio dello scenario, come le scrive archive_print:
 * impostazioni.json com'è nello scenario. La copia del file è vuota: in
 * Documenti nessuno la legge.
 */
function scenarioPrints(scenario: Scenario): E2EControl["prints"] {
  const prints: E2EControl["prints"] = {};
  for (const entry of scenario.archive ?? []) {
    const settings = scenario.prints?.[entry.id];
    if (entry.kind !== "print" || !settings) continue;
    const path = entry.files[0] ?? "";
    prints[entry.id] = {
      settings: JSON.stringify(settings, null, 2),
      fileName: path.slice(path.lastIndexOf("/") + 1),
      mime: entry.format === "pdf" ? "application/pdf" : "image/jpeg",
      file: new Uint8Array(),
    };
  }
  return prints;
}

const invalidPages = (why: string) => ({ kind: "invalid-pages", message: `pagine non valide: ${why}` });

/**
 * Il corpo di save_pages, come parse() di archive/pages.rs: 4 byte con la
 * lunghezza dell'intestazione (u32 little endian), l'intestazione JSON
 * `{ name, dpi, pages: [lunghezza di ogni pagina] }`, poi i byte delle pagine
 * JPEG, senza byte in più o in meno. Da 1 a 40 pagine, dpi tra 72 e 1200.
 */
async function readSavedPages(body: ArrayBuffer): Promise<SavedPages> {
  const bytes = new Uint8Array(body);
  if (bytes.length < 4) throw invalidPages("busta troppo corta");
  const headerLength = new DataView(body).getUint32(0, true);
  if (4 + headerLength > bytes.length) throw invalidPages("intestazione troppo lunga");
  let header: { name?: unknown; dpi?: unknown; pages?: unknown };
  try {
    header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + headerLength)));
  } catch {
    throw invalidPages("intestazione non valida");
  }
  const { name, dpi, pages } = header;
  if (typeof name !== "string" || !Number.isInteger(dpi) || !Array.isArray(pages)) throw invalidPages("intestazione non valida");
  if (Number(dpi) < 72 || Number(dpi) > 1200) throw invalidPages("risoluzione fuori misura");
  if (pages.length < 1 || pages.length > 40) throw invalidPages("da 1 a 40 pagine");
  if (!pages.every((n) => Number.isInteger(n) && n > 0)) throw invalidPages("lunghezze non valide");
  const lengths = pages as number[];
  let at = 4 + headerLength;
  if (at + lengths.reduce((sum, n) => sum + n, 0) !== bytes.length) throw invalidPages("lunghezze che non tornano");
  const read: SavedPages["pages"] = [];
  for (const length of lengths) {
    const jpeg = bytes.subarray(at, at + length);
    at += length;
    const size = jpeg[0] === 0xff && jpeg[1] === 0xd8 ? await readImageSize(new Blob([jpeg])) : null;
    if (!size) throw invalidPages("una pagina non è un JPEG");
    read.push({ ...size, bytes: length });
  }
  const trimmed = name.trim();
  if (!trimmed || /[/\\]|\.\./.test(trimmed) || !isValidDocumentName(trimmed)) {
    throw { kind: "invalid-name", message: "Nome non valido" } satisfies CommandError;
  }
  return { name: trimmed, dpi: Number(dpi), pages: read };
}

/**
 * Il `format` dell'intestazione di save_pages (già letta da readSavedPages):
 * "pdf" o "jpeg", assente se non c'è (archive/pages.rs vale allora `pdf`).
 * Un altro valore è un errore `invalid-pages`, come serde in Rust.
 */
function readSaveFormat(body: ArrayBuffer): SaveFormat | undefined {
  const headerLength = new DataView(body).getUint32(0, true);
  const { format } = JSON.parse(new TextDecoder().decode(new Uint8Array(body, 4, headerLength))) as { format?: unknown };
  if (format === undefined) return undefined;
  if (format !== "pdf" && format !== "jpeg") throw invalidPages("formato sconosciuto");
  return format;
}

/**
 * Il corpo di replace_pages, come open_envelope e jpeg_pages di
 * archive/pages.rs: la busta di save_pages con l'intestazione `{ id, dpi,
 * pages: [lunghezza di ogni pagina] }`. Da 1 a 40 pagine JPEG, dpi tra 72 e
 * 1200, senza byte in più o in meno.
 */
async function readReplacedPages(body: ArrayBuffer): Promise<ReplacedPages> {
  const bytes = new Uint8Array(body);
  if (bytes.length < 4) throw invalidPages("busta troppo corta");
  const headerLength = new DataView(body).getUint32(0, true);
  if (4 + headerLength > bytes.length) throw invalidPages("intestazione troppo lunga");
  let header: { id?: unknown; dpi?: unknown; pages?: unknown };
  try {
    header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + headerLength)));
  } catch {
    throw invalidPages("intestazione non valida");
  }
  const { id, dpi, pages } = header;
  if (typeof id !== "string" || !Number.isInteger(dpi) || !Array.isArray(pages)) throw invalidPages("intestazione non valida");
  if (Number(dpi) < 72 || Number(dpi) > 1200) throw invalidPages("risoluzione fuori misura");
  if (pages.length < 1 || pages.length > 40) throw invalidPages("da 1 a 40 pagine");
  if (!pages.every((n) => Number.isInteger(n) && n > 0)) throw invalidPages("lunghezze non valide");
  const lengths = pages as number[];
  let at = 4 + headerLength;
  if (at + lengths.reduce((sum, n) => sum + n, 0) !== bytes.length) throw invalidPages("lunghezze che non tornano");
  const read: ReplacedPages["pages"] = [];
  for (const length of lengths) {
    const jpeg = bytes.subarray(at, at + length);
    at += length;
    const size = jpeg[0] === 0xff && jpeg[1] === 0xd8 ? await readImageSize(new Blob([jpeg])) : null;
    if (!size) throw invalidPages("una pagina non è un JPEG");
    read.push({ ...size, bytes: length });
  }
  return { id, dpi: Number(dpi), pages: read };
}

/**
 * I file di una scansione sostituita con `count` pagine, come replaced_files
 * di archive/pages.rs: il PDF tiene il suo nome; i JPEG prendono "<nome>.jpg"
 * o "<nome> – N.jpg", con `<nome>` preso dal primo file di prima.
 */
function replacedFiles(old: ArchiveEntry, count: number): string[] {
  const first = old.files[0] ?? `${old.name}.${old.format === "pdf" ? "pdf" : "jpg"}`;
  if (old.format === "pdf") return [first];
  let stem = first.replace(/\.(jpe?g)$/i, "");
  if (old.files.length > 1) stem = stem.replace(/ – \d+$/, "");
  return Array.from({ length: count }, (_, i) => (count === 1 ? `${stem}.jpg` : `${stem} – ${i + 1}.jpg`));
}

/** I byte in base64, a pezzi per non superare il numero di argomenti di String.fromCharCode */
function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

/**
 * Il corpo di export_document e share_document, come Archive::export_target
 * di archive/pages.rs: la busta di save_pages con l'intestazione `{ name,
 * format, dpi, pages: [lunghezza di ogni parte] }`. Le parti sono pagine
 * JPEG (da 1 a 40), oppure una sola parte con il PDF di partenza, che vuole
 * `format: "pdf"`. Con `withAnchor` (share_document) l'intestazione ha anche
 * `anchor: { x, y, width, height }`.
 */
async function readExportEnvelope(body: ArrayBuffer, withAnchor: true): Promise<ExportedDocument & { anchor: ShareAnchor }>;
async function readExportEnvelope(body: ArrayBuffer, withAnchor: false): Promise<ExportedDocument>;
async function readExportEnvelope(body: ArrayBuffer, withAnchor: boolean): Promise<ExportedDocument & { anchor?: ShareAnchor }> {
  const bytes = new Uint8Array(body);
  if (bytes.length < 4) throw invalidPages("busta troppo corta");
  const headerLength = new DataView(body).getUint32(0, true);
  if (4 + headerLength > bytes.length) throw invalidPages("intestazione troppo lunga");
  let header: { name?: unknown; format?: unknown; dpi?: unknown; pages?: unknown; anchor?: unknown };
  try {
    header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + headerLength)));
  } catch {
    throw invalidPages("intestazione non valida");
  }
  const { name, format, dpi, pages } = header;
  if (typeof name !== "string" || !Number.isInteger(dpi) || !Array.isArray(pages)) throw invalidPages("intestazione non valida");
  if (format !== "pdf" && format !== "jpeg") throw invalidPages("formato sconosciuto");
  if (Number(dpi) < 72 || Number(dpi) > 1200) throw invalidPages("risoluzione fuori misura");
  if (pages.length < 1 || pages.length > 40) throw invalidPages("da 1 a 40 pagine");
  if (!pages.every((n) => Number.isInteger(n) && n > 0)) throw invalidPages("lunghezze non valide");
  const lengths = pages as number[];
  let at = 4 + headerLength;
  if (at + lengths.reduce((sum, n) => sum + n, 0) !== bytes.length) throw invalidPages("lunghezze che non tornano");
  const read: ExportedPart[] = [];
  for (const length of lengths) {
    const part = bytes.subarray(at, at + length);
    at += length;
    if (new TextDecoder("latin1").decode(part.subarray(0, 5)) === "%PDF-") {
      if (lengths.length !== 1) throw invalidPages("un PDF va mandato da solo");
      if (format !== "pdf") throw invalidPages("un PDF non si salva in JPEG");
      read.push({ kind: "pdf", bytes: length, data: toBase64(part) });
      continue;
    }
    const size = part[0] === 0xff && part[1] === 0xd8 ? await readImageSize(new Blob([part])) : null;
    if (!size) throw invalidPages("una pagina non è un JPEG");
    read.push({ kind: "jpeg", ...size, bytes: length });
  }
  const envelope: ExportedDocument = { name, format, dpi: Number(dpi), pages: read };
  if (!withAnchor) return envelope;
  const anchor = header.anchor as Partial<Record<keyof ShareAnchor, unknown>> | undefined;
  const numbers = ["x", "y", "width", "height"] as const;
  if (!anchor || typeof anchor !== "object" || !numbers.every((k) => typeof anchor[k] === "number")) {
    throw invalidPages("manca il pulsante della condivisione");
  }
  return { ...envelope, anchor: { x: Number(anchor.x), y: Number(anchor.y), width: Number(anchor.width), height: Number(anchor.height) } };
}

/**
 * I file che export_document scrive nel percorso scelto, come
 * Archive::export_pages: un PDF o un JPEG solo esattamente lì; più pagine
 * JPEG nella stessa cartella, "<nome> – 1.jpg", "<nome> – 2.jpg" (`<nome>`
 * senza estensione). La cartella è il nome dell'ultima cartella del percorso.
 */
function exportedFiles(path: string, envelope: ExportedDocument): { files: string[]; folder: string } {
  const slash = path.lastIndexOf("/");
  const dir = path.slice(0, slash);
  const folder = dir.slice(dir.lastIndexOf("/") + 1);
  if (envelope.format !== "jpeg" || envelope.pages.length === 1) return { files: [path], folder };
  const stem = path.slice(slash + 1).replace(/\.[^.]*$/, "");
  return { files: envelope.pages.map((_, i) => `${dir}/${stem} – ${i + 1}.jpg`), folder };
}

/**
 * Un PDF A4 di `pages` pagine, ognuna con un riquadro e il suo numero (come
 * makePdf di e2e/fixtures.ts): il contenuto finto di una scansione in PDF.
 */
function scanPdf(pages: number): Uint8Array {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body) && objects.length;
  const catalog = add("<< /Type /Catalog /Pages 2 0 R >>");
  add(""); // Pages, scritto dopo
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const kids: number[] = [];
  for (let n = 1; n <= pages; n++) {
    const stream = `0.85 0.9 1 rg 60 60 475 722 re f 0 0 0 rg BT /F1 64 Tf 150 420 Td (Pagina ${n}) Tj ET`;
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(
      add(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${content} 0 R ` +
          `/Resources << /Font << /F1 ${font} 0 R >> >> >>`,
      ),
    );
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${pages} >>`;
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(out, (c) => c.charCodeAt(0));
}

/** Il nome di un file senza la cartella, come `file_name()` di Rust */
const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/**
 * La busta di read_document, come archive/pages.rs: 4 byte con la lunghezza
 * dell'intestazione (u32 little endian), l'intestazione JSON `{ name, files:
 * [{ fileName, mime, bytes }] }`, poi i byte di ogni file nell'ordine.
 */
function documentEnvelope(name: string, files: { fileName: string; mime: string; data: Uint8Array }[]): ArrayBuffer {
  const header = new TextEncoder().encode(
    JSON.stringify({ name, files: files.map((f) => ({ fileName: f.fileName, mime: f.mime, bytes: f.data.length })) }),
  );
  const body = new Uint8Array(4 + header.length + files.reduce((n, f) => n + f.data.length, 0));
  new DataView(body.buffer).setUint32(0, header.length, true);
  body.set(header, 4);
  let at = 4 + header.length;
  for (const f of files) {
    body.set(f.data, at);
    at += f.data.length;
  }
  return body.buffer;
}

/** Il corpo di print_page: lunghezza, intestazione JSON, JPEG (api/printer.ts, FramedPage). */
function readPage(body: ArrayBuffer) {
  const view = new DataView(body);
  const headerLength = view.getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(body, 4, headerLength))) as {
    target: Endpoint;
    options: PrintOptions;
  };
  const jpeg = new Uint8Array(body, 4 + headerLength);
  return { ...header, jpeg };
}

export function installMockBackend() {
  if (!window.__E2E_MOTION__) skipMotion();
  const initial = window.__E2E_SCENARIO__;
  let scenario: Scenario = SCENARIOS[isScenario(initial) ? initial : "pronta"];
  let held = false;
  let nextJobId = 101;
  let sends = 0;
  const jobs = new Map<number, Job>();
  /** La scansione in corso: come activity.rs, una sola alla volta */
  let scan: { cancelled: boolean } | null = null;
  /**
   * Come activity.rs: lo scanner preso (dalla partenza alla fine della
   * lettura, non durante il salvataggio), le pagine in invio, e lavori e
   * pagine senza risposta con l'ultima volta che qualcuno li ha seguiti.
   */
  let scanner = false;
  let scannerHeld = false;
  let sending = 0;
  const pending = new Map<string, number>();
  const jobKey = (id: unknown) => `job ${Number(id)}`;
  const sentKey = (name: unknown) => `sent ${String(name)}`;
  const renew = (key: string) => {
    if (pending.has(key)) pending.set(key, Date.now());
  };

  /** Perché la scansione non può partire, come `State::printing` */
  function printingConflict(): CommandError | null {
    const now = Date.now();
    for (const [key, at] of pending) if (now - at >= LEASE_MS) pending.delete(key);
    if (sending > 0 || [...pending.values()].some((at) => now - at < FOLLOWED_MS)) {
      return { kind: "printing", message: "c'è una stampa in corso: la scansione può partire quando è finita" };
    }
    if (pending.size > 0) {
      return { kind: "finishing", message: "la stampante sta ancora finendo l'ultima pagina: la scansione può partire tra poco" };
    }
    return null;
  }
  let nextScanSeq = 1;
  /** Come activity.rs: fino a quando la stampante fa la manutenzione */
  let maintainingUntil = 0;
  /** I dettagli letti almeno una volta: maintenance.rs li ha da parte */
  let detailsRead = false;
  function maintenanceConflict(): CommandError | null {
    return Date.now() < maintainingUntil
      ? { kind: "maintenance", message: "la stampante sta facendo la manutenzione: può ripartire quando ha finito" }
      : null;
  }

  const control: E2EControl = {
    setScenario(name) {
      scenario = SCENARIOS[name];
    },
    hold(on) {
      held = on;
    },
    holdScanner(on) {
      scannerHeld = on;
    },
    ageActivity(ms) {
      for (const [key, at] of pending) pending.set(key, at - ms);
    },
    faults: [],
    abortPages: [],
    jobStatusDown: false,
    slowGiveUp: false,
    keepJpegs: false,
    jpegs: [],
    calls: [],
    pages: [],
    canceled: [],
    overlaps: [],
    unknown: [],
    archive: [...(scenario.archive ?? [])],
    prints: scenarioPrints(scenario),
    compositions: {},
    compositionError: null,
    archivePrintError: null,
    savedPages: [],
    savePagesError: null,
    replacedPages: [],
    replacePagesError: null,
    exportError: null,
    exported: [],
    shared: [],
    shareError: null,
    scanSaveError: null,
    scans: [],
    scanEvents: [],
    scanEventsAt: [],
    tempScans: {},
    tempScanImages: [],
    scannerSearches: 0,
    opened: [],
    revealed: [],
    deleted: [],
    trashed: [],
    trashError: null,
    brokenPreviews: [],
    brokenPrintSettings: [],
    brokenDocumentFiles: [],
    documentFileDelayMs: 0,
    missingFiles: [],
    maintenance: [],
    maintenanceBusyMs: 150_000,
    incoming: [...(window.__E2E_INCOMING__ ?? [])],
    async deliver(files) {
      control.incoming.push(...files);
      await emit(DOCUMENT_OPENED_EVENT);
    },
    takeOpenedError: null,
    pdfService: { installed: false, error: null },
    pruneError: scenario.pruneError ?? null,
    usageError: scenario.usageError ?? null,
    pruneHeld: scenario.pruneHeld ?? false,
  };
  window.__e2e = control;

  /**
   * Come la coda seriale della parte Rust (queue.rs): una richiesta alla
   * volta, e il turno dura finché `work` non ha finito. Una stampante che non
   * risponde fa fallire ogni richiesta; a `work` arriva il suo stato.
   */
  let queue: Promise<unknown> = Promise.resolve();
  /** Stati chiesti finora (vedi `powerSaveUnreadFirst`) */
  let statusReads = 0;
  function toPrinter<T>(latency: number, work: (status: PrinterStatus, at: Scenario) => T | Promise<T>, target?: unknown): Promise<T> {
    const next = queue.then(async () => {
      await sleep(latency);
      const at = scenarioAt(target);
      return work(reachable(at), at);
    });
    queue = next.catch(() => {});
    return next;
  }
  /** Una richiesta della ricerca dello scanner, contata in `scannerSearches` finché non risponde */
  async function searchingScanner<T>(work: () => Promise<T>): Promise<T> {
    control.scannerSearches++;
    try {
      return await work();
    } finally {
      control.scannerSearches--;
    }
  }
  /** Come `toPrinter`, per lo scanner (eSCL): risponde anche con la stampa bloccata */
  function toScanner<T>(latency: number, work: () => T | Promise<T>, target?: unknown): Promise<T> {
    const next = queue.then(async () => {
      await sleep(latency);
      scannerReachable(scenarioAt(target));
      return work();
    });
    queue = next.catch(() => {});
    return next;
  }

  /** Lo scenario visto da questo indirizzo: quello di un'altra stampante (`others`), o il suo */
  const scenarioAt = (target: unknown): Scenario => {
    const other = scenario.others?.[(target as Partial<Endpoint> | undefined)?.host ?? ""];
    return other ? { ...scenario, statusError: undefined, scannerError: undefined, ...other } : scenario;
  };
  /** Lo stato dello scenario, o l'errore di una stampante che non risponde */
  const reachable = (at: Scenario): PrinterStatus => {
    if (!at.status) throw at.statusError ?? unreachable();
    return at.status;
  };
  /**
   * Lo scanner sta su un'altra porta (eSCL): con la stampa bloccata
   * (`stalled`, stall.rs) risponde lo stesso; con la stampante spenta no
   */
  const scannerReachable = (at: Scenario) => {
    if (at.scannerError) throw at.scannerError;
    if (at.statusError?.kind !== "stalled") reachable(at);
  };

  /** Una pagina che arriva: resta ferma finché i lavori sono fermi (hold) */
  async function scanPage(current: { cancelled: boolean }) {
    while (held && !current.cancelled) await sleep(50);
    if (current.cancelled) throw { kind: "cancelled", message: "scansione annullata" } satisfies CommandError;
  }

  /**
   * Le pagine delle scansioni temporanee lette finora: la prossima è larga
   * TEMP_PAGE_STEP px in più (l'anteprima JPEG ridisegnata, nelle stesse
   * proporzioni), così ogni pagina temporanea ha una misura diversa
   */
  let tempPagesRead = 0;
  async function tempPageJpeg(): Promise<Uint8Array> {
    const image = new Image();
    image.src = previewUrl;
    await image.decode();
    const width = image.naturalWidth + TEMP_PAGE_STEP * tempPagesRead++;
    const height = Math.round((width * image.naturalHeight) / image.naturalWidth);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")?.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) throw new Error("pagina temporanea non codificata");
    return new Uint8Array(await blob.arrayBuffer());
  }

  const entryOf = (id: unknown) => {
    const entry = control.archive.find((e) => e.id === id);
    if (!entry) throw notFound();
    return entry;
  };

  /**
   * Come start_scan in commands/scan.rs: avanzamento sul Channel, poi salva e
   * restituisce la scansione. Come in escl/job.rs passa dalla coda della
   * stampante: la preparazione (capacità e lavoro) e l'attesa di ogni pagina,
   * che tiene la coda finché la pagina non arriva.
   */
  async function startScan(request: { settings: ScanSettings; format: SaveFormat; name: string }, onEvent: unknown) {
    const channel = channelSender<ScanEvent>(onEvent);
    if (scan || scanner || scannerHeld) {
      throw { kind: "scanning", message: "c'è già una scansione in corso" } satisfies CommandError;
    }
    const conflict = printingConflict() ?? maintenanceConflict();
    if (conflict) throw conflict;
    const current = { cancelled: false };
    scan = current;
    scanner = true;
    const send = (e: ScanEvent) => {
      control.scanEventsAt.push(Date.now());
      control.scanEvents.push(e);
      channel.send(e);
    };
    try {
      control.scans.push(request);
      const feeder = request.settings.source === "feeder";
      await toScanner(SCAN_MS.start, () => {
        if (feeder && scenario.adf === "empty") {
          throw { kind: "feeder-empty", message: "non ci sono fogli nell'alimentatore" } satisfies CommandError;
        }
      });
      send({ event: "started" });
      const sheets = feeder ? (scenario.feederSheets ?? 3) : 1;
      const stop = feeder ? scenario.feederStop : undefined;
      const pages = stop ? Math.min(stop.pages, sheets) : sheets;
      let bytes = 0;
      for (let page = 1; page <= pages; page++) {
        // Pagine lente (scanPageMs): la pagina parte quando tocca a lei nella
        // coda della stampante, con l'avanzamento `scanning`, e arriva
        // esattamente `scanPageMs` dopo
        const slowMs = scenario.scanPageMs;
        if (slowMs !== undefined) {
          await toScanner(0, async () => {
            send({ event: "scanning", page });
            await sleep(slowMs);
            await scanPage(current);
          });
          bytes += pageBytes(page);
          send({ event: "pageReceived", page, bytes: pageBytes(page) });
          continue;
        }
        send({ event: "scanning", page });
        await toScanner(SCAN_MS.page, () => scanPage(current));
        bytes += pageBytes(page);
        send({ event: "pageReceived", page, bytes: pageBytes(page) });
      }
      // Lo scanner ha finito: il salvataggio non tiene ferma la stampa
      scanner = false;
      send({ event: "saving" });
      await sleep(SCAN_MS.save);
      // Come on_archive di commands/scan.rs: un errore dell'archivio non lascia voci nuove
      if (control.scanSaveError) throw control.scanSaveError;
      const createdAt = Date.now();
      // Come archive/temp.rs: con keep "temp" le pagine restano JPEG fuori
      // dall'indice, con una voce `temp-<id>` che solo read_document conosce
      if ((request as { keep?: unknown }).keep === "temp") {
        const temp: ArchiveEntry = {
          id: `temp-${createdAt}-${nextScanSeq++}`,
          name: "Scansione",
          files: Array.from({ length: pages }, (_, i) => `${i + 1}.jpg`),
          format: "jpeg",
          pages,
          resolution: request.settings.resolution,
          color: request.settings.color,
          createdAt,
          bytes,
          kind: "scan",
          copies: 1,
        };
        control.tempScans[temp.id] = temp;
        const tempOutcome: ScanOutcome = { entry: temp, incomplete: stop ? { pages, reason: stop.reason } : null };
        return tempOutcome;
      }
      const entry: ArchiveEntry = {
        id: `${createdAt}-${nextScanSeq++}`,
        name: request.name,
        files: scanFiles(control.archive, request.name, request.format, pages),
        format: request.format,
        pages,
        resolution: request.settings.resolution,
        color: request.settings.color,
        createdAt,
        bytes: request.format === "pdf" ? bytes + 2_100 : bytes,
        kind: "scan",
        copies: 1,
      };
      control.archive.unshift(entry);
      const outcome: ScanOutcome = { entry, incomplete: stop ? { pages, reason: stop.reason } : null };
      return outcome;
    } finally {
      scan = null;
      scanner = false;
      channel.end();
    }
  }

  /** La carta finita o lo sportello aperto fermano i lavori, come sulla stampante vera */
  const printerStopped = () => scenario.status?.state === "stopped";

  mockWindows("main");
  mockIPC(async (cmd, payload) => {
    const args = payload instanceof ArrayBuffer ? { bytes: payload.byteLength } : payload;
    control.calls.push({ cmd, at: Date.now(), args });
    const a = (payload ?? {}) as Record<string, unknown>;

    switch (cmd) {
      case "discover_printers":
        await sleep(LATENCY_MS.discover);
        return scenario.found;

      case "parse_printer_address":
        return { host: String(a.input).trim(), port: 631, path: "ipp/print" };

      case "printer_status": {
        const first = statusReads++ === 0 && scenario.powerSaveUnreadFirst;
        return toPrinter(LATENCY_MS.status, (status): PrinterStatus => ({
          ...status,
          ...(first && { powerSave: null }),
          checkedAt: Date.now(),
        }), a.target);
      }

      case "printer_capabilities":
        return toPrinter(LATENCY_MS.status, (_, at) => at.capabilities ?? CAPABILITIES, a.target);

      case "printer_borderless":
        return toPrinter(LATENCY_MS.status, () => {
          if (scenario.borderlessError) throw scenario.borderlessError;
          return scenario.borderless ?? [];
        });

      case "print_page": {
        if (!(payload instanceof ArrayBuffer)) throw new Error("print_page vuole un corpo binario");
        if (scanner || scannerHeld) {
          throw { kind: "scanning", message: "c'è una scansione in corso: la stampa può partire quando è finita" } satisfies CommandError;
        }
        const maintaining = maintenanceConflict();
        if (maintaining) throw maintaining;
        const { target, options, jpeg } = readPage(payload);
        sending += 1;
        return toPrinter(LATENCY_MS.page, async () => {
          if (scenario.rejectPrint) throw scenario.rejectPrint;
          sends += 1;
          const fault = control.faults.find((f) => f.send === sends);
          if (fault && !fault.accepted) throw fault.error;
          const size = jpeg[0] === 0xff && jpeg[1] === 0xd8 ? await readImageSize(new Blob([jpeg])) : null;
          if (!size) throw { kind: "invalid-request", message: "la pagina non è un'immagine JPEG" };
          const open = [...jobs.values()].filter((j) => !finished(j.state));
          if (open.length > 0) control.overlaps.push(`${options.jobName} con il lavoro ${open[0].id} ancora aperto`);
          const id = nextJobId++;
          jobs.set(id, { id, name: options.jobName, polls: 0, state: "pending" });
          control.pages.push({ jobId: id, jobName: options.jobName, host: target.host, options, bytes: jpeg.length, ...size });
          if (control.keepJpegs) control.jpegs.push(jpeg.slice());
          if (fault) throw fault.error;
          pending.set(jobKey(id), Date.now());
          return id;
        }, target)
          .catch((e: unknown) => {
            // Senza risposta la pagina può essere partita: si cerca (lib.rs, AppState::print)
            if ((e as CommandError).kind === "unreachable") pending.set(sentKey(options.jobName), Date.now());
            throw e;
          })
          .finally(() => {
            sending -= 1;
          });
      }

      case "print_job_status":
        return toPrinter(LATENCY_MS.job, (): JobStatus => {
          if (control.jobStatusDown) throw unreachable();
          const job = jobs.get(Number(a.jobId));
          if (!job) return { state: "gone", message: null, finished: true, reasons: [] };
          if (!held && !printerStopped() && !finished(job.state)) {
            job.polls += 1;
            job.state = JOB_STEPS[Math.min(job.polls, JOB_STEPS.length - 1)];
            const nth = control.pages.findIndex((p) => p.jobId === job.id) + 1;
            if (job.state === "completed" && control.abortPages.includes(nth)) job.state = "aborted";
          }
          if (finished(job.state)) pending.delete(jobKey(job.id));
          else renew(jobKey(job.id));
          const reasons = printerStopped() && !finished(job.state) ? ["printer-stopped"] : [];
          const message = job.state === "aborted" ? "errore interno della stampante" : null;
          return { state: job.state, message, finished: finished(job.state), reasons };
        });

      case "find_print_job":
        return toPrinter(LATENCY_MS.job, () => {
          renew(sentKey(a.jobName));
          const job = [...jobs.values()].find((j) => j.name === a.jobName);
          if (job) {
            pending.delete(sentKey(a.jobName));
            pending.set(jobKey(job.id), Date.now());
          }
          return job?.id ?? null;
        });

      case "cancel_print_job":
        return toPrinter(LATENCY_MS.job, () => {
          const job = jobs.get(Number(a.jobId));
          if (job) job.state = "canceled";
          pending.delete(jobKey(a.jobId));
          control.canceled.push(Number(a.jobId));
          return null;
        });

      case "plugin:opener|open_url":
        return null;

      // Scansione e archivio. L'archivio si legge all'avvio; lo scanner
      // quando si apre Scansione.
      case "list_scans":
        // Come archive.rs: dalla più recente, solo le scansioni
        return [...control.archive].filter((e) => (e.kind ?? "scan") === "scan").sort((x, y) => y.createdAt - x.createdAt);

      case "list_documents":
        // Tutti i documenti, dal più recente
        return [...control.archive].sort((x, y) => y.createdAt - x.createdAt);

      // Risponde subito: gli screenshot dell'editor a stampa finita non cambiano
      case "archive_print": {
        if (!(payload instanceof ArrayBuffer)) throw invalidPrint("manca la stampa da archiviare");
        if (control.archivePrintError) throw control.archivePrintError;
        const print = readPrint(payload);
        const createdAt = Date.now();
        const id = `${createdAt}-${nextScanSeq++}`;
        const name = printNameFor(control.archive, print.name);
        const fileName = `${name}.${print.format === "pdf" ? "pdf" : "jpg"}`;
        const entry: ArchiveEntry = {
          id,
          name,
          files: [`stampe/${id}/${fileName}`],
          format: print.format,
          pages: print.pages,
          resolution: 0,
          color: print.color,
          createdAt,
          bytes: print.file.length,
          kind: "print",
          copies: print.copies,
        };
        control.archive.unshift(entry);
        control.prints[id] = {
          settings: print.settings,
          fileName,
          mime: print.format === "pdf" ? "application/pdf" : "image/jpeg",
          file: print.file.slice(),
        };
        return entry;
      }

      // Come save_composition di archive/compositions.rs: nuova, o la stessa
      // voce con i dati e la data di adesso
      case "save_composition": {
        if (!(payload instanceof ArrayBuffer)) throw invalidComposition("manca la composizione da salvare");
        if (control.compositionError) throw control.compositionError;
        const { id, name, stored, size } = readSentComposition(payload, control.compositions);
        const createdAt = Date.now();
        const old = id === undefined ? null : entryOf(id);
        const entryId = old?.id ?? `${createdAt}-${nextScanSeq++}`;
        const entry: ArchiveEntry = {
          id: entryId,
          name: old?.name ?? printNameFor(control.archive, name.trim() || "Composizione"),
          files: [`composizioni/${entryId}/composizione.json`],
          format: "pdf",
          pages: stored.composition.sheets.length,
          resolution: 0,
          color: "color",
          createdAt,
          bytes: size,
          kind: "composition",
          copies: 1,
        };
        if (old) control.archive.splice(control.archive.indexOf(old), 1, entry);
        else control.archive.unshift(entry);
        control.compositions[entryId] = stored;
        return entry;
      }

      case "read_composition": {
        const entry = entryOf(a.id);
        const stored = control.compositions[entry.id];
        if (!stored || control.missingFiles.includes(entry.id)) throw notFound();
        const { composition, sources } = stored;
        const listed = sources.map(({ id, fileName, mime, data }) => ({ id, fileName, mime, bytes: data.length }));
        const header = new TextEncoder().encode(JSON.stringify({ name: entry.name, composition, sources: listed }));
        const length = new Uint8Array(4);
        new DataView(length.buffer).setUint32(0, header.length, true);
        return new Blob([length, header, ...sources.map((s) => s.data as BlobPart)]).arrayBuffer();
      }

      // Come save_pages di archive/pages.rs: un PDF nuovo, in elenco come scansione
      case "save_pages": {
        if (!(payload instanceof ArrayBuffer)) throw invalidPages("mancano le pagine da salvare");
        const saved = await readSavedPages(payload);
        // Il formato chiesto, così com'è arrivato; senza, un PDF come prima
        const format = readSaveFormat(payload);
        if (format) saved.format = format;
        if (control.savePagesError) throw control.savePagesError;
        control.savedPages.push(saved);
        const createdAt = Date.now();
        // Con "jpeg" un JPEG per pagina, come una scansione: i file "<nome> – N.jpg" di scanFiles
        if (format === "jpeg") {
          const entry: ArchiveEntry = {
            id: `${createdAt}-${nextScanSeq++}`,
            name: saved.name,
            files: scanFiles(control.archive, saved.name, "jpeg", saved.pages.length),
            format: "jpeg",
            pages: saved.pages.length,
            resolution: saved.dpi,
            color: "color",
            createdAt,
            bytes: saved.pages.reduce((sum, p) => sum + p.bytes, 0),
            kind: "scan",
          };
          control.archive.unshift(entry);
          return entry;
        }
        const entry: ArchiveEntry = {
          id: `${createdAt}-${nextScanSeq++}`,
          name: saved.name,
          files: scanFiles(control.archive, saved.name, "pdf", saved.pages.length),
          format: "pdf",
          pages: saved.pages.length,
          resolution: saved.dpi,
          color: "color",
          createdAt,
          bytes: saved.pages.reduce((sum, p) => sum + p.bytes, 0),
          kind: "scan",
        };
        control.archive.unshift(entry);
        return entry;
      }

      // Come replace_pages di archive/pages.rs: le pagine nuove allo stesso
      // nome di file, con id, nome, data e formato di prima; la voce resta al
      // suo posto. Prima la busta, poi la voce (`not-found`), poi una stampa
      // (`invalid-pages`). Con un errore la scansione resta com'era.
      case "replace_pages": {
        if (!(payload instanceof ArrayBuffer)) throw invalidPages("mancano le pagine da salvare");
        const replaced = await readReplacedPages(payload);
        const old = entryOf(replaced.id);
        if (old.kind === "print" || old.kind === "composition") throw invalidPages("si sostituiscono solo le pagine di una scansione");
        if (control.replacePagesError) throw control.replacePagesError;
        control.replacedPages.push(replaced);
        const updated: ArchiveEntry = {
          ...old,
          files: replacedFiles(old, replaced.pages.length),
          pages: replaced.pages.length,
          resolution: replaced.dpi,
          bytes: replaced.pages.reduce((sum, p) => sum + p.bytes, 0),
        };
        control.archive.splice(control.archive.indexOf(old), 1, updated);
        return updated;
      }

      // Come export_document di commands/archive.rs: la busta si controlla
      // prima della finestra Salva di sistema (qui `saveDialog`); chiusa senza
      // scegliere risponde null, altrimenti `{ files, folder }`. L'archivio non
      // cambia.
      case "export_document": {
        if (!(payload instanceof ArrayBuffer)) throw invalidPages("manca il documento da salvare");
        const envelope = await readExportEnvelope(payload, false);
        control.exported.push(envelope);
        await sleep(LATENCY_MS.status);
        const chosen =
          control.saveDialog === undefined
            ? `/Users/prova/Scrivania/${envelope.name || "Documento"}.${envelope.format === "pdf" ? "pdf" : "jpg"}`
            : control.saveDialog;
        if (chosen === null) return null;
        if (control.exportError) throw control.exportError;
        return exportedFiles(chosen, envelope);
      }

      // Come share_document di commands/mac.rs: la busta di export_document
      // con `anchor` nell'intestazione. Nessun pannello vero: si registra in
      // `shared` e si risponde null.
      case "share_document": {
        if (!(payload instanceof ArrayBuffer)) throw invalidPages("manca il documento da condividere");
        const envelope = await readExportEnvelope(payload, true);
        control.shared.push({ cmd: "share_document", ...envelope });
        await sleep(LATENCY_MS.status);
        if (control.shareError) throw control.shareError;
        return null;
      }

      // Come share_archived di commands/mac.rs: i file del documento così come
      // sono, aperti nel pannello sopra il pulsante `anchor`.
      case "share_archived": {
        const entry = entryOf(a.id);
        if (entry.kind === "composition") throw isComposition();
        const anchor = a.anchor as Partial<Record<keyof ShareAnchor, unknown>> | undefined;
        const numbers = ["x", "y", "width", "height"] as const;
        if (!anchor || typeof anchor !== "object" || !numbers.every((k) => typeof anchor[k] === "number")) {
          throw invalidPages("manca il pulsante della condivisione");
        }
        control.shared.push({
          cmd: "share_archived",
          id: entry.id,
          anchor: { x: Number(anchor.x), y: Number(anchor.y), width: Number(anchor.width), height: Number(anchor.height) },
        });
        await sleep(LATENCY_MS.status);
        if (control.shareError) throw control.shareError;
        return null;
      }

      case "print_settings": {
        const entry = entryOf(a.id);
        const print = control.prints[entry.id];
        if (entry.kind !== "print" || !print) throw archiveError("not-print", "non è una stampa");
        if (control.brokenPrintSettings.includes(entry.id)) throw { kind: "archive", message: "impostazioni.json illeggibile" } satisfies CommandError;
        return print.settings;
      }

      case "document_file": {
        if (control.documentFileDelayMs > 0) await sleep(control.documentFileDelayMs);
        const entry = entryOf(a.id);
        const print = control.prints[entry.id];
        if (entry.kind !== "print" || !print) throw archiveError("not-print", "non è una stampa");
        if (control.brokenDocumentFiles.includes(entry.id)) throw { kind: "archive", message: "copia del file illeggibile" } satisfies CommandError;
        // La busta di prints.rs: lunghezza, intestazione { fileName, mime }, file
        const header = new TextEncoder().encode(JSON.stringify({ fileName: print.fileName, mime: print.mime }));
        const body = new Uint8Array(4 + header.length + print.file.length);
        new DataView(body.buffer).setUint32(0, header.length, true);
        body.set(header, 4);
        body.set(print.file, 4 + header.length);
        return body.buffer;
      }

      // Come read_document di archive/pages.rs: i file del documento nella
      // busta. Una scansione PDF è un PDF A4 di `pages` pagine, ogni JPG
      // l'anteprima JPEG, una stampa la sua copia salvata. Una voce che non
      // c'è, o i cui file non ci sono più, è `not-found`.
      case "read_document": {
        // Una scansione temporanea: "Scansione" con l'anteprima JPEG per ogni
        // pagina, poi la sua cartella sparisce (una seconda lettura è not-found)
        const temp = control.tempScans[String(a.id)];
        if (temp) {
          delete control.tempScans[temp.id];
          // Ogni pagina temporanea con una misura sua, nell'ordine in cui
          // arriva: così save_pages (savedPages) dice in che ordine le riceve
          const tempPages: Parameters<typeof documentEnvelope>[1] = [];
          for (const f of temp.files) tempPages.push({ fileName: f, mime: "image/jpeg", data: control.tempScanImages.shift() ?? (await tempPageJpeg()) });
          return documentEnvelope(temp.name, tempPages);
        }
        const entry = entryOf(a.id);
        if (entry.kind === "composition") throw isComposition();
        if (control.missingFiles.includes(entry.id)) throw notFound();
        const print = control.prints[entry.id];
        if (entry.kind === "print" && print) {
          return documentEnvelope(entry.name, [{ fileName: print.fileName, mime: print.mime, data: print.file }]);
        }
        if (entry.format === "pdf") {
          return documentEnvelope(entry.name, [{ fileName: baseName(entry.files[0] ?? `${entry.name}.pdf`), mime: "application/pdf", data: scanPdf(entry.pages) }]);
        }
        const jpeg = new Uint8Array(await (await fetch(previewUrl)).arrayBuffer());
        return documentEnvelope(
          entry.name,
          entry.files.map((f) => ({ fileName: baseName(f), mime: "image/jpeg", data: jpeg })),
        );
      }

      case "scan_preview": {
        entryOf(a.id);
        if (control.brokenPreviews.includes(String(a.id))) throw { kind: "archive", message: "anteprima illeggibile" } satisfies CommandError;
        // Come la Response di Rust: i byte arrivano come ArrayBuffer
        return (await fetch(previewUrl)).arrayBuffer();
      }

      case "open_scan":
        if (entryOf(a.id).kind === "composition") throw isComposition();
        control.opened.push(String(a.id));
        return null;

      case "reveal_scan":
        entryOf(a.id);
        control.revealed.push(String(a.id));
        return null;

      case "delete_scan": {
        const entry = entryOf(a.id);
        control.archive.splice(control.archive.indexOf(entry), 1);
        control.deleted.push(entry.id);
        return null;
      }

      // Il Cestino del Mac (T18): con trashError il documento resta
      case "trash_document": {
        const entry = entryOf(a.id);
        if (control.trashError) throw control.trashError;
        control.archive.splice(control.archive.indexOf(entry), 1);
        control.trashed.push(entry.id);
        return null;
      }

      case "rename_document":
        return renameEntry(control.archive, entryOf(a.id), String(a.name));

      case "start_scan":
        return startScan(a.request as Parameters<typeof startScan>[0], a.onEvent);

      case "cancel_scan":
        if (scan) scan.cancelled = true;
        return null;

      // Ricerca mDNS, fuori dalla coda come in lib.rs
      case "find_scanner":
        return searchingScanner(async () => {
          await sleep(LATENCY_MS.discover);
          scannerReachable(scenarioAt(a.printer));
          return { target: { ...SCANNER, host: (a.printer as Endpoint).host } };
        });

      case "scanner_capabilities":
        return searchingScanner(() =>
          toScanner(LATENCY_MS.status, () => scenario.scannerCapabilities ?? SCANNER_CAPABILITIES, a.target),
        );

      case "scanner_status":
        return toScanner(LATENCY_MS.status, () => ({ state: "Idle", adf: scenario.adf ?? "loaded" }), a.target);

      // Dettagli e manutenzione (maintenance.rs), dalla stessa coda
      case "printer_details": {
        // Come AppState::printer_details: mentre la stampante lavora niente
        // letture, si tiene quello che si sa
        const working = scan || scanner || scannerHeld || maintenanceConflict() || printingConflict();
        if (working && !detailsRead) throw { kind: "busy", message: "la stampante è occupata: riprova tra poco" } satisfies CommandError;
        if (working) return scenario.details ?? DETAILS;
        return toPrinter(LATENCY_MS.status, (_, at) => {
          detailsRead = true;
          return at.details ?? DETAILS;
        }, a.target);
      }

      case "run_maintenance": {
        // Come Activity::begin_maintenance: prima la scansione, poi un'altra manutenzione, poi la stampa
        const scanning: CommandError | null =
          scan || scanner || scannerHeld ? { kind: "scanning", message: "c'è una scansione in corso: la stampa può partire quando è finita" } : null;
        const conflict = scanning ?? maintenanceConflict() ?? printingConflict();
        if (conflict) throw conflict;
        return toPrinter(LATENCY_MS.status, () => {
          const err = scenario.maintenanceError;
          // Partito (o forse partito) il comando, i dettagli si dimenticano come
          // fa Maintenance::forget: durante la manutenzione printer_details è busy
          if (!err || err.kind === "unsure") detailsRead = false;
          // Senza risposta il comando può essere partito: la stampante resta prenotata
          if (err?.kind === "unsure") maintainingUntil = Date.now() + (err.retryInMs ?? 0);
          if (err) throw err;
          control.maintenance.push(a.command as MaintenanceCommand);
          maintainingUntil = Date.now() + control.maintenanceBusyMs;
          return control.maintenanceBusyMs;
        });
      }

      // Come take_opened_documents di commands/mac.rs: tutti i file in coda,
      // nell'ordine di arrivo, nella busta di read_document con `name` vuoto
      // (zero file se la coda è vuota); la coda si svuota.
      case "take_opened_documents": {
        await sleep(LATENCY_MS.job);
        if (control.takeOpenedError) throw control.takeOpenedError;
        const taken = control.incoming.splice(0);
        return documentEnvelope(
          "",
          taken.map((f) => ({ fileName: f.fileName, mime: f.mime, data: Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0)) })),
        );
      }

      // «Stampa con PrintDesk» nel menu PDF (commands/mac.rs, pdf_service.rs)
      case "pdf_service_installed":
        await sleep(LATENCY_MS.job);
        return control.pdfService.installed;

      case "install_pdf_service":
        await sleep(LATENCY_MS.status);
        if (control.pdfService.error) throw control.pdfService.error;
        control.pdfService.installed = true;
        return null;

      // Lo spazio delle copie delle stampe (lotto 5, T2): la somma dei byte
      // delle stampe nell'archivio, e quante sono
      case "archive_usage": {
        await sleep(LATENCY_MS.job);
        if (control.usageError) throw control.usageError;
        const prints = control.archive.filter((e) => e.kind === "print");
        return { bytes: prints.reduce((sum, e) => sum + e.bytes, 0), prints: prints.length };
      }

      // Toglie le stampe salvate più di `olderThanDays` giorni fa rispetto a
      // Date.now() (l'ora fissa della prova); le scansioni restano. Risponde
      // quante ne ha tolte e quanti byte. Ogni chiamata resta in `calls`,
      // nell'ordine insieme a list_documents.
      case "prune_prints": {
        const days = a.olderThanDays;
        if (typeof days !== "number" || !Number.isInteger(days) || days < 1) {
          throw { kind: "invalid-request", message: "olderThanDays non valido" };
        }
        while (control.pruneHeld) await sleep(50);
        await sleep(LATENCY_MS.job);
        if (control.pruneError) throw control.pruneError;
        const limit = Date.now() - days * 24 * 3_600_000;
        const old = control.archive.filter((e) => e.kind === "print" && e.createdAt < limit);
        for (const entry of old) {
          control.archive.splice(control.archive.indexOf(entry), 1);
          delete control.prints[entry.id];
        }
        return { removed: old.length, bytes: old.reduce((sum, e) => sum + e.bytes, 0) };
      }

      default:
        // Finestra ed eventi di Tauri: niente da fare in un browser
        if (cmd === "plugin:window|is_fullscreen") return control.fullscreen ?? false;
        if (cmd.startsWith("plugin:window|") || cmd.startsWith("plugin:event|")) return null;
        control.unknown.push(cmd);
        throw new Error(`comando sconosciuto nel finto backend: ${cmd}`);
    }
    // Gli eventi (listen, emit) li gestisce mockIPC: emit arriva a listen come
    // l'evento `document-opened` della parte Rust
  }, { shouldMockEvents: true });

  // Il momento in cui ogni comando finisce, nel suo Call (`doneAt`): mockIPC
  // chiama il gestore subito, quindi l'ultimo Call registrato è il suo
  const ipc = (window as unknown as { __TAURI_INTERNALS__: { invoke: (...args: unknown[]) => Promise<unknown> } })
    .__TAURI_INTERNALS__;
  const mockInvoke = ipc.invoke;
  ipc.invoke = (...args: unknown[]) => {
    const result = mockInvoke(...args);
    // Gli eventi non passano dal gestore e non hanno un Call
    if (String(args[0]).startsWith("plugin:event|")) return result;
    const call = control.calls[control.calls.length - 1];
    const done = () => {
      if (call) call.doneAt = Date.now();
    };
    result.then(done, done);
    return result;
  };
}
