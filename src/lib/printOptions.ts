// Opzioni di stampa offerte solo se la stampante le dichiara
// (document-format-supported, media-supported, media-type-supported…).
import type { BorderlessMedia, Capabilities, MediaSize, PrintOptions, Quality } from "../api";
import { formatRange } from "./pageRange";
import { plural } from "./words";

export const MAX_COPIES = 99;

export interface Choice<T extends string = string> {
  value: T;
  label: string;
}

export interface MediaChoice extends MediaSize {
  label: string;
}

/** Le scelte da offrire, calcolate una volta dalle capacità della stampante. */
export interface PrintChoices {
  /** Formati con un nome noto, nell'ordine di design/Main.dc.html */
  media: MediaChoice[];
  /** Gli altri formati dichiarati dalla stampante */
  otherMedia: MediaChoice[];
  mediaTypes: Choice[];
  qualities: Choice<Quality>[];
  color: boolean;
  monochrome: boolean;
  jpeg: boolean;
  /** La stampante sa togliere i margini (Capabilities.zeroMargins) */
  zeroMargins: boolean;
  /** Le carte senza bordi, lette a parte (useBorderless): vuoto finché non arrivano */
  borderless: BorderlessMedia[];
  /** I valori predefiniti dichiarati dalla stampante */
  defaults: Pick<Capabilities, "defaultMedia" | "defaultMediaType" | "defaultQuality">;
}

export interface PrintSettings {
  media: string;
  mediaType: string;
  quality: Quality;
  color: boolean;
  copies: number;
  /** Senza bordi, dove il formato lo permette (vedi borderlessFor) */
  borderless: boolean;
  /** Fronte/retro guidato: l'utente gira i fogli a metà stampa */
  duplex: boolean;
}

// L'ordine conta: è quello del menu.
const MEDIA_LABELS: Record<string, string> = {
  iso_a4_210x297mm: "A4 · 21 × 29,7 cm",
  iso_a5_148x210mm: "A5 · 14,8 × 21 cm",
  iso_a6_105x148mm: "A6 · 10,5 × 14,8 cm",
  "om_small-photo_100x150mm": "Foto 10 × 15 cm",
  na_5x7_5x7in: "Foto 13 × 18 cm",
  iso_b5_176x250mm: "B5 · 17,6 × 25 cm",
  "na_letter_8.5x11in": "Lettera (USA)",
  "na_legal_8.5x14in": "Legal (USA)",
  iso_dl_110x220mm: "Busta DL",
  iso_c5_162x229mm: "Busta C5",
  iso_c6_114x162mm: "Busta C6",
};

// L'ordine conta: è quello del menu. Gli altri tipi dichiarati vengono dopo,
// con un nome generico.
const MEDIA_TYPE_LABELS: Record<string, string> = {
  stationery: "Carta comune",
  "photographic-glossy": "Fotografica lucida",
  "com.hp.specialty-glossy": "Speciale lucida (brochure)",
  "com.hp.specialty-matte": "Speciale opaca (brochure)",
};

const QUALITY_LABELS: Record<Quality, string> = {
  draft: "Bozza",
  normal: "Normale",
  high: "Alta",
};

const cm = (hmm: number) => (hmm / 1000).toLocaleString("it-IT", { maximumFractionDigits: 1 });

/** "na_executive_7.25x10.5in" → "Executive"; vuoto se la parola chiave non ha un nome */
function genericMediaName(keyword: string): string {
  const name = keyword.split("_")[1] ?? "";
  return name
    .split("-")
    .filter(Boolean)
    .map((w) => (/^[a-c]\d+$/i.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(" ");
}

/** "na_executive_7.25x10.5in" → "Executive · 18,4 × 26,7 cm" */
export function genericMediaLabel(m: MediaSize): string {
  const pretty = genericMediaName(m.keyword);
  const size = `${cm(m.widthHmm)} × ${cm(m.heightHmm)} cm`;
  return pretty ? `${pretty} · ${size}` : size;
}

/**
 * Il nome breve di una carta dalla sola parola chiave, senza le capacità
 * della stampante (una stampa archiviata): "A4", "Foto 10 × 15 cm", "Executive"
 */
export function mediaName(keyword: string): string {
  const known = MEDIA_LABELS[keyword];
  return known ? known.split(" · ")[0] : genericMediaName(keyword) || keyword;
}

/** "stationery" → "Carta comune"; gli altri tipi con un nome generico */
export const mediaTypeLabel = (keyword: string) => MEDIA_TYPE_LABELS[keyword] ?? genericMediaTypeLabel(keyword);

export const qualityLabel = (quality: Quality) => QUALITY_LABELS[quality];

/** "com.hp.advanced-photo" → "Advanced photo" */
export function genericMediaTypeLabel(keyword: string): string {
  const name = keyword.slice(keyword.lastIndexOf(".") + 1).replace(/-/g, " ");
  return name ? name[0].toUpperCase() + name.slice(1) : keyword;
}

/** `borderless`: le carte senza bordi, quando sono arrivate (useBorderless) */
export function choicesFor(caps: Capabilities, borderless: BorderlessMedia[] = []): PrintChoices {
  const byKeyword = new Map(caps.media.map((m) => [m.keyword, m]));
  const media = Object.entries(MEDIA_LABELS).flatMap(([keyword, label]) => {
    const m = byKeyword.get(keyword);
    return m ? [{ ...m, label }] : [];
  });
  const otherMedia = caps.media
    .filter((m) => !(m.keyword in MEDIA_LABELS))
    .map((m) => ({ ...m, label: genericMediaLabel(m) }));
  const known = Object.keys(MEDIA_TYPE_LABELS);
  const mediaTypes = [
    ...known.filter((t) => caps.mediaTypes.includes(t)),
    ...caps.mediaTypes.filter((t) => !known.includes(t)),
  ].map((value) => ({ value, label: mediaTypeLabel(value) }));
  const qualities = (Object.keys(QUALITY_LABELS) as Quality[])
    .filter((q) => caps.qualities.includes(q))
    .map((value) => ({ value, label: QUALITY_LABELS[value] }));
  return {
    media,
    otherMedia,
    mediaTypes,
    qualities,
    color: caps.color,
    monochrome: caps.monochrome,
    jpeg: caps.jpeg,
    zeroMargins: caps.zeroMargins === true,
    borderless,
    defaults: {
      defaultMedia: caps.defaultMedia,
      defaultMediaType: caps.defaultMediaType,
      defaultQuality: caps.defaultQuality,
    },
  };
}

export function findMedia(c: PrintChoices, keyword: string): MediaChoice | undefined {
  return c.media.find((m) => m.keyword === keyword) ?? c.otherMedia.find((m) => m.keyword === keyword);
}

const DEFAULT_MEDIA = "iso_a4_210x297mm";

/**
 * Le impostazioni di partenza: quelle dell'ultima volta se la stampante le
 * accetta ancora, altrimenti i suoi valori predefiniti.
 */
export function defaultSettings(c: PrintChoices, previous?: Partial<PrintSettings> | null): PrintSettings {
  const pick = <T extends string>(options: T[], fallback: T, ...wanted: (T | null | undefined)[]): T =>
    wanted.find((w): w is T => !!w && options.includes(w)) ?? options[0] ?? fallback;
  return {
    media: pick(
      [...c.media, ...c.otherMedia].map((m) => m.keyword),
      DEFAULT_MEDIA,
      previous?.media,
      c.defaults.defaultMedia,
      DEFAULT_MEDIA,
    ),
    mediaType: pick(
      c.mediaTypes.map((t) => t.value),
      "stationery",
      previous?.mediaType,
      c.defaults.defaultMediaType,
    ),
    quality: pick(
      c.qualities.map((q) => q.value),
      "normal",
      previous?.quality,
      c.defaults.defaultQuality,
    ),
    color: c.color && (previous?.color ?? true) ? true : !c.monochrome,
    copies: Math.min(MAX_COPIES, Math.max(1, Math.round(Number(previous?.copies) || 1))),
    borderless: previous?.borderless === true,
    duplex: previous?.duplex === true,
  };
}

/** Il lato lungo dei formati piccoli, fino all'A5 */
const SMALL_MEDIA_HMM = 21050;

/**
 * Il senza bordi conta per questa carta: un formato piccolo o la carta
 * fotografica, su una stampante che sa togliere i margini. Solo allora si
 * chiedono le carte senza bordi (useBorderless), che può essere lento.
 */
export function borderlessMatters(s: Pick<PrintSettings, "media" | "mediaType">, c: PrintChoices): boolean {
  const m = findMedia(c, s.media);
  return c.zeroMargins && !!m && (Math.max(m.widthHmm, m.heightHmm) <= SMALL_MEDIA_HMM || s.mediaType.includes("photo"));
}

/** Il formato e il tipo di carta scelti si stampano senza bordi? Mai le buste. */
export const canBorderless = (s: Pick<PrintSettings, "media" | "mediaType">, c: PrintChoices) =>
  !s.mediaType.includes("envelope") &&
  c.borderless.some((m) => m.keyword === s.media && (m.mediaTypes === null || m.mediaTypes.includes(s.mediaType)));

/**
 * Senza bordi davvero: la scelta resta salvata anche con un formato che non lo
 * permette (la busta di oggi), e torna valida con la carta fotografica di domani.
 */
export const borderlessFor = (s: PrintSettings, c: PrintChoices) => s.borderless && canBorderless(s, c);

/** Cosa non va nelle impostazioni, in parole semplici; null se si può stampare. */
export function validateSettings(s: PrintSettings, c: PrintChoices): string | null {
  if (!c.jpeg) return "Questa stampante non accetta immagini JPEG: PrintDesk non sa ancora stamparci.";
  if (!findMedia(c, s.media)) return "La stampante non accetta questo formato di carta.";
  if (!c.mediaTypes.some((t) => t.value === s.mediaType)) return "La stampante non accetta questo tipo di carta.";
  if (!c.qualities.some((q) => q.value === s.quality)) return "La stampante non offre questa qualità.";
  if (s.color && !c.color) return "La stampante non stampa a colori.";
  if (!s.color && !c.monochrome) return "La stampante non stampa in bianco e nero.";
  if (!Number.isInteger(s.copies) || s.copies < 1 || s.copies > MAX_COPIES) {
    return `Le copie vanno da 1 a ${MAX_COPIES}.`;
  }
  return null;
}

/** Le opzioni di una pagina, per print_page. */
export function toPrintOptions(s: PrintSettings, c: PrintChoices, jobName: string): PrintOptions {
  const m = findMedia(c, s.media);
  if (!m) throw new Error("Formato carta non valido");
  return {
    widthHmm: m.widthHmm,
    heightHmm: m.heightHmm,
    mediaType: s.mediaType,
    quality: s.quality,
    color: s.color,
    jobName,
    borderless: borderlessFor(s, c),
  };
}


/** "3 pagine · fronte/retro · a colori · A4 · carta comune" */
export function summary(s: PrintSettings, c: PrintChoices, pages: number): string {
  const type = c.mediaTypes.find((t) => t.value === s.mediaType);
  const media = findMedia(c, s.media);
  const parts = [
    plural(pages, "pagina", "pagine"),
    s.copies > 1 ? `${s.copies} copie` : null,
    s.duplex && pages > 1 ? "fronte/retro" : null,
    s.color ? "a colori" : "bianco e nero",
    media && mediaShort(media),
    borderlessFor(s, c) ? "senza bordi" : null,
    type?.label.toLowerCase(),
  ];
  return parts.filter(Boolean).join(" · ");
}

/** "A4", "Foto 10 × 15 cm": il formato senza la misura */
export const mediaShort = (m: MediaChoice) => m.label.split(" · ")[0];

/**
 * Il riepilogo sopra il pulsante: quanti fogli escono, e come.
 * "2 copie di 2 pagine, fronte e retro: 2 fogli A4." e, con le copie,
 * "Le copie escono già in ordine (1-2, 1-2)."
 */
export function sheetSummary(s: PrintSettings, c: PrintChoices, order: readonly number[]): { head: string; copies: string | null } {
  const n = order.length;
  const twoSided = s.duplex && n > 1;
  const perCopy = twoSided ? Math.ceil(n / 2) : n;
  const media = findMedia(c, s.media);
  const pages = plural(n, "pagina", "pagine");
  const what = s.copies > 1 ? `${s.copies} copie di ${pages}` : pages;
  const how = [twoSided ? "fronte e retro" : "solo fronte", s.color ? "a colori" : "in bianco e nero"].join(", ");
  const paper = [plural(perCopy * s.copies, "foglio", "fogli"), media && mediaShort(media), borderlessFor(s, c) ? "senza bordi" : null]
    .filter(Boolean)
    .join(" ");
  let copies: string | null = null;
  if (s.copies > 1 && n > 1) {
    // Le copie sono giri ripetuti di tutte le pagine (printRun.planSheets)
    const one = formatRange(order, 0);
    copies = one.length <= 12 ? `Le copie escono già in ordine (${one}, ${one}).` : "Le copie escono già in ordine.";
  }
  return { head: `${what}, ${how}: ${paper}.`, copies };
}
