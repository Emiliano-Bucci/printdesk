// Logica della scansione senza React: scelte offerte, parole e date.
import type {
  AdfKind,
  ArchiveEntry,
  CommandError,
  InputCaps,
  SaveFormat,
  ScanColor,
  ScannerCapabilities,
  ScanSettings,
  ScanSource,
} from "../api";
import { plural } from "./words";

export interface QualityOption {
  dpi: number;
  /** "300 dpi": le schede di Documenti */
  label: string;
  /** "Bozza", "Documento" o "Foto": il pannello "Scansiona più pagine" */
  name: QualityName;
}

export type QualityName = "Bozza" | "Documento" | "Foto";

/** Le tre qualità del design (bassa, normale, alta) prese tra quelle dello
 *  scanner. La OfficeJet 3830 non ha 150 dpi: la bassa diventa 200. Ogni
 *  qualità tiene il nome del suo posto, anche se lo scanner non ha le altre. */
export function qualityOptions(input: InputCaps | null | undefined): QualityOption[] {
  const wanted: [QualityName, number, number[]][] = [
    // Senza capability si mostra 200: la OfficeJet 3830 non ha 150 dpi, e
    // così l'etichetta non cambia quando le capability arrivano
    ["Bozza", 200, [150, 200, 100]],
    ["Documento", 300, [300]],
    ["Foto", 600, [600]],
  ];
  const available = input?.resolutions;
  const options: QualityOption[] = [];
  for (const [name, fallback, choices] of wanted) {
    const dpi = available ? choices.find((d) => available.includes(d)) : fallback;
    if (dpi !== undefined && !options.some((o) => o.dpi === dpi)) options.push({ dpi, label: `${dpi} dpi`, name });
  }
  return options;
}

export const inputFor = (caps: ScannerCapabilities | null | undefined, source: ScanSource) =>
  (source === "feeder" ? caps?.adf : caps?.platen) ?? null;

export const colorMode = (color: ScanColor) => (color === "color" ? "RGB24" : "Grayscale8");

export function supportsColor(input: InputCaps | null, color: ScanColor) {
  return !input || input.colorModes.includes(colorMode(color));
}

export const DEFAULT_SETTINGS: ScanSettings = { source: "platen", resolution: 300, color: "color" };

/** Mette le impostazioni d'accordo con lo scanner: sorgente che c'è,
 *  colore supportato, qualità tra quelle offerte. */
export function fitSettings(settings: ScanSettings, caps: ScannerCapabilities | null): ScanSettings {
  if (!caps) return settings;
  const source: ScanSource = inputFor(caps, settings.source) ? settings.source : "platen";
  const input = inputFor(caps, source);
  const color: ScanColor = supportsColor(input, settings.color) ? settings.color : settings.color === "color" ? "gray" : "color";
  const options = qualityOptions(input);
  const resolution = options.some((o) => o.dpi === settings.resolution)
    ? settings.resolution
    : (options.find((o) => o.dpi === 300) ?? options[0])?.dpi ?? settings.resolution;
  return { ...settings, source, color, resolution };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "Scansione 2026-12-15 10.12": si ordina da solo nel Finder (niente ":") */
export function scanName(date: Date): string {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `Scansione ${day} ${pad(date.getHours())}.${pad(date.getMinutes())}`;
}

const WEEKDAYS = ["dom", "lun", "mar", "mer", "gio", "ven", "sab"];
const MONTHS = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];

/** "oggi, 10:12", "ieri, 17:30", "lun, 16:20", "12 nov" (con l'anno se è un altro) */
export function formatWhen(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const days = Math.round((today.getTime() - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (days <= 0) return `oggi, ${time}`;
  if (days === 1) return `ieri, ${time}`;
  if (days < 7) return `${WEEKDAYS[d.getDay()]}, ${time}`;
  const year = d.getFullYear() === today.getFullYear() ? "" : ` ${d.getFullYear()}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`;
  return `${(bytes / 1_000_000).toFixed(1).replace(".", ",")} MB`;
}

/** Il nome come appare nel Finder */
export function fileLabel(entry: ArchiveEntry): string {
  if (entry.files.length === 1) return entry.files[0];
  return `${entry.name} (${entry.files.length} JPG)`;
}

/** "PDF · 2 pagine · 300 dpi · a colori · 840 KB" */
export function entryMeta(entry: ArchiveEntry): string {
  return [
    entry.format === "pdf" ? "PDF" : "JPG",
    entry.pages === 1 ? "1 pagina" : `${entry.pages} pagine`,
    `${entry.resolution} dpi`,
    entry.color === "color" ? "a colori" : "in grigi",
    formatBytes(entry.bytes),
  ].join(" · ");
}

/** Cosa dire per ogni stato dell'alimentatore; null dove basta il consiglio di sempre */
const FEEDER_TEXT: Record<AdfKind, string | null> = {
  loaded: "Fogli pronti nell'alimentatore.",
  empty: "L'alimentatore è vuoto: metti i fogli a faccia in su.",
  processing: "L'alimentatore sta già lavorando: aspetta che finisca.",
  jam: "Foglio inceppato nell'alimentatore: toglilo e riprova.",
  mispick: "Il foglio non è stato preso: rimettilo e riprova.",
  multipick: "Ha preso più fogli insieme: sistemali e riprova.",
  "hatch-open": "Lo sportello dell'alimentatore è aperto: chiudilo.",
  other: null,
};

/** Con un tono la scansione non può partire: ambra se basta sistemare i fogli o aspettare, rosso se è un blocco */
export const FEEDER_TONE: Record<AdfKind, "ambra" | "rosso" | null> = {
  loaded: null,
  empty: "ambra",
  processing: "ambra",
  jam: "rosso",
  mispick: "ambra",
  multipick: "ambra",
  "hatch-open": "rosso",
  other: null,
};

/** La riga sopra il pulsante con l'alimentatore scelto */
export const feederHint = (adf: AdfKind | null) =>
  (adf && FEEDER_TEXT[adf]) ?? "Metti i fogli nell'alimentatore a faccia in su.";

/**
 * Dove è arrivata la scansione. `at`: quando è arrivato l'avanzamento
 * (Date.now()), per misurare quanto dura una pagina (pageEstimate).
 */
export type ScanPhase =
  | { step: "starting" }
  | { step: "scanning"; page: number; at?: number }
  | { step: "received"; page: number; bytes: number; at?: number }
  | { step: "saving"; format: SaveFormat; at?: number };

/** La stima della pagina in corso: a che punto è e quanti secondi mancano */
export interface PageEstimate {
  percent: number;
  seconds: number;
}

/**
 * eSCL non dice a che punto è una pagina: si stima dalla durata media delle
 * pagine già arrivate (`durations`, in ms) e da quanto è partita questa
 * (`elapsed`, in ms). Ferma al 95% e a 1 secondo se la pagina tarda; senza
 * pagine di prima nessuna stima.
 */
export function pageEstimate(durations: readonly number[], elapsed: number): PageEstimate | null {
  if (durations.length === 0) return null;
  const mean = durations.reduce((sum, d) => sum + d, 0) / durations.length;
  if (!(mean > 0)) return null;
  const spent = Math.max(0, elapsed);
  return {
    percent: Math.min(95, Math.floor((100 * spent) / mean)),
    seconds: Math.max(1, Math.ceil((mean - spent) / 1000)),
  };
}

/**
 * Fra quanti ms la stima cambia (la percentuale o i secondi), al più `max`:
 * il pannello la ricalcola proprio allora. Senza stima, `max`.
 */
export function estimateChangeIn(durations: readonly number[], elapsed: number, max: number): number {
  const now = pageEstimate(durations, elapsed);
  if (!now || now.percent >= 95) return max;
  const mean = durations.reduce((sum, d) => sum + d, 0) / durations.length;
  const nextPercent = Math.ceil(((now.percent + 1) * mean) / 100) - elapsed;
  const nextSecond = now.seconds > 1 ? mean - (now.seconds - 1) * 1000 - elapsed : Infinity;
  return Math.max(1, Math.min(max, Math.ceil(nextPercent), Math.ceil(nextSecond)));
}

/** "Dal vetro", "Dall'alimentatore": da dove arrivano le pagine della scansione */
export const sourceWords = (source: ScanSource) => (source === "feeder" ? "Dall'alimentatore" : "Dal vetro");

/**
 * La riga sotto il titolo "Nuova scansione": da dove, poi le pagine arrivate e
 * quella in corso. "Dal vetro, 3 pagine", "Dal vetro, 2 pagine pronte, la 3ª in corso"
 */
export function scanModeDetail(source: ScanSource, ready: number, current: number | null): string {
  const pages = plural(ready, "pagina", "pagine");
  return [
    sourceWords(source),
    ready > 0 && (current === null ? pages : `${pages} ${ready === 1 ? "pronta" : "pronte"}`),
    current !== null && `la ${current}ª in corso`,
  ]
    .filter(Boolean)
    .join(", ");
}

/** Quello che la fascia del pannello dice: ambra se basta aspettare o sistemare i fogli, rossa se è un guasto */
export interface ScanNotice {
  tone: "ambra" | "rosso";
  title: string;
  /** Cosa c'era fra il titolo e il testo: la fascia letta tutta è il messaggio intero */
  join: string;
  text: string;
  /** L'alimentatore si è fermato a metà: si continua da lì */
  resume?: true;
  /** Lo scanner non risponde: si può cercare di nuovo */
  search?: true;
}

/** Un messaggio in due parti: la prima frase è il titolo, il resto il testo */
export function noticeOf(message: string, tone: ScanNotice["tone"]): ScanNotice {
  const m = /^(.+?)(\. |: )(.+)$/s.exec(message);
  return m ? { tone, title: m[1], join: m[2], text: m[3] } : { tone, title: message, join: "", text: "" };
}

/** Errori che passano da soli, o sistemando i fogli */
const PASSING: readonly CommandError["kind"][] = ["busy", "printing", "finishing", "maintenance", "scanning", "feeder-empty", "feeder"];

/** La fascia per un errore della scansione, con il testo di scanErrorText; null se è stata annullata */
export function scanErrorNotice(error: CommandError): ScanNotice | null {
  const text = scanErrorText(error);
  if (text === null) return null;
  const notice = noticeOf(text, PASSING.includes(error.kind) ? "ambra" : "rosso");
  return error.kind === "unreachable" ? { ...notice, search: true } : notice;
}

/**
 * L'alimentatore si è fermato a metà in modalità scansione: le pagine arrivate
 * sono nella colonna. Quanti fogli c'erano non si sa: lo scanner non lo dice.
 * `reason` è il testo di escl/stop.rs
 */
export function incompleteScanNotice(pages: number, reason: string): ScanNotice {
  const jam = reason.includes("inceppato");
  return {
    tone: "ambra",
    title: pages === 1 ? "È arrivata 1 pagina" : `Sono arrivate ${pages} pagine`,
    join: ". ",
    text: `${jam ? `Il foglio ${pages + 1} si è inceppato. Toglilo, rimetti` : `${sentence(reason)} Rimetti`} i fogli che mancano e continua: le pagine si aggiungono in fondo.`,
    resume: true,
  };
}

export function progressText(phase: ScanPhase): string {
  switch (phase.step) {
    case "starting":
      return "Preparo lo scanner…";
    case "scanning":
      return phase.page === 1 ? "Scansiono…" : `Scansiono la pagina ${phase.page}…`;
    case "received":
      return `Pagina ${phase.page} arrivata (${formatBytes(phase.bytes)}).`;
    case "saving":
      return phase.format === "pdf" ? "Salvo il PDF…" : "Salvo le immagini…";
  }
}

const trimEnd = (s: string) => s.replace(/[.\s]+$/, "");
/** Un frammento di Rust come frase: maiuscola e un solo punto finale. */
const sentence = (s: string) => {
  const t = trimEnd(s);
  return `${t.charAt(0).toUpperCase()}${t.slice(1)}.`;
};

/** "Non trovo lo scanner: tempo scaduto." senza doppio punto se il messaggio ne ha già uno. */
export const withCause = (what: string, message: string) => `${what}: ${trimEnd(message)}.`;

/** Il messaggio da mostrare per un errore della scansione; null se è stata
 *  annullata da chi la stava facendo. */
export function scanErrorText(error: CommandError): string | null {
  switch (error.kind) {
    case "cancelled":
      return null;
    case "unreachable":
      return "Lo scanner non risponde. Controlla che la stampante sia accesa e sul Wi‑Fi, poi riprova.";
    case "busy":
      return "La stampante è occupata. Riprova tra qualche secondo.";
    case "printing":
      return "La stampante sta stampando: la scansione può partire quando ha finito.";
    case "finishing":
      return "La stampante sta ancora finendo l'ultima pagina: riprova tra poco.";
    case "maintenance":
      return "La stampante sta facendo la manutenzione: la scansione può partire quando ha finito.";
    case "scanning":
      return "C'è già una scansione in corso: aspetta che finisca.";
    case "feeder-empty":
      return "Non ci sono fogli nell'alimentatore. Mettili a faccia in su e riprova.";
    case "feeder":
      // Già tradotto da Rust: "foglio inceppato nell'alimentatore", …
      return `${sentence(error.message)} Controlla i fogli e riprova.`;
    case "unsupported":
      // Già una frase intera (escl::resolve)
      return error.message;
    // Frasi corte: la riga di stato ne mostra due righe, il resto è nel title
    case "archive":
    case "not-found":
      return withCause("Scansione non salvata", error.message);
    case "not-indexed":
      // Il file c'è: lo mostra l'Archivio quando rilegge l'elenco
      return "Salvata, ma l'Archivio non si è aggiornato: riaprilo.";
    case "storage":
      // "impossibile conservare la pagina: …"
      return `${sentence(error.message)} Controlla lo spazio sul Mac.`;
    default:
      return `Qualcosa non ha funzionato: ${error.message}.`;
  }
}
