// Trasforma le pagine di un PDF o di un'immagine in JPEG della misura del foglio:
// la stampante non legge i PDF e accetta un solo documento per lavoro.

import { IMAGE_EXTENSIONS, IMAGE_TYPES, readImageDpi, readImageSize } from "./imageSize";

const MM_PER_INCH = 25.4;

/** Come diventa il foglio: misura, risoluzione e peso massimo del JPEG. */
export interface SheetOptions {
  /** Misura del foglio in centesimi di millimetro (A4 = 21000 x 29700) */
  widthHmm: number;
  heightHmm: number;
  dpi?: number;
  /** Qualità JPEG, da 0 a 1 */
  quality?: number;
  /** Peso massimo di una pagina: oltre si abbassa la qualità JPEG */
  maxBytes?: number;
}

/** Pixel del foglio: centesimi di millimetro a dpi, arrotondati. */
export function pagePixels(widthHmm: number, heightHmm: number, dpi = 300): { width: number; height: number } {
  const px = (hmm: number) => Math.round((hmm / 100 / MM_PER_INCH) * dpi);
  return { width: px(widthHmm), height: px(heightHmm) };
}

/** Peso massimo di un JPEG per la OfficeJet (jpeg-k-octets-supported = 12288 KB) */
export const PRINTER_MAX_JPEG_BYTES = 12288 * 1024;

/** File più grandi non si aprono: pdf.js e il decoder li terrebbero tutti in memoria. */
export const MAX_FILE_BYTES = 200 * 1024 * 1024;
/** Pagine per stampa. */
export const MAX_PAGES = 100;
/** Pixel di un'immagine (100 megapixel): oltre, la decodifica occupa troppa memoria. */
export const MAX_IMAGE_PIXELS = 100_000_000;

/**
 * Pixel di un foglio (40 megapixel, circa 160 MB di canvas). Un formato
 * grande a 300 dpi li supererebbe: si abbassa la risoluzione invece di
 * creare un canvas che il webview non regge.
 */
export const MAX_SHEET_PIXELS = 40_000_000;

/** Pixel del foglio entro MAX_SHEET_PIXELS, a dpi o meno. */
export function sheetPixels(widthHmm: number, heightHmm: number, dpi = 300): { width: number; height: number } {
  const full = pagePixels(widthHmm, heightHmm, dpi);
  if (full.width * full.height <= MAX_SHEET_PIXELS) return full;
  const lower = Math.floor(dpi * Math.sqrt(MAX_SHEET_PIXELS / (full.width * full.height)));
  return pagePixels(widthHmm, heightHmm, lower);
}

/**
 * Ruotare di 90° quando sorgente e foglio hanno orientamenti diversi: una foto
 * orizzontale su un foglio verticale riempie il foglio invece di restare piccola.
 */
export function shouldRotate(srcW: number, srcH: number, dstW: number, dstH: number): boolean {
  if (srcW === srcH || dstW === dstH) return false;
  return srcW > srcH !== dstW > dstH;
}

/**
 * Come la pagina entra nel foglio: intera (Adatta), alla sua misura vera
 * (Reale, quello che esce dal foglio si taglia) o riempiendolo (Riempi, quello
 * che avanza si taglia invece di lasciare bande bianche).
 */
export type Fit = "fit" | "actual" | "fill";

export const FITS: readonly Fit[] = ["fit", "actual", "fill"];

/**
 * Senza bordi Adatta lascerebbe bande bianche, cioè i bordi: diventa Riempi.
 * Reale resta: è la misura vera, chiesta apposta.
 */
export const effectiveFit = (fit: Fit, borderless: boolean): Fit => (borderless && fit === "fit" ? "fill" : fit);

/** Come va la pagina sul foglio, oltre alla rotazione automatica */
export interface PageLook {
  /** Adatta se assente */
  fit?: Fit;
  /** Quarti di giro in senso orario scelti dall'utente, sopra la rotazione automatica */
  turns?: number;
  /** Capovolta: il retro di un fronte/retro, se la stampante riprende il foglio dall'altro lato */
  upsideDown?: boolean;
}

/** Dove e come la sorgente finisce sul foglio */
export interface Placement {
  /** Rotazione in senso orario: 0, 90, 180 o 270 */
  rotation: number;
  scale: number;
  /** Il rettangolo che la parte occupa sul foglio, già ruotata */
  rect: { x: number; y: number; width: number; height: number };
}

/** Punti tipografici per pollice: l'unità delle pagine PDF */
const PDF_POINTS_PER_INCH = 72;
/**
 * Una foto di solito non dice quanto è grande sul foglio (i dpi
 * dell'intestazione sono quasi sempre 72, cioè nessuna scelta): Reale la
 * stampa allora a 300 dpi, la risoluzione delle stampe fotografiche. Se il file
 * ne scrive altri (readImageDpi) valgono quelli.
 */
const PHOTO_DPI = 300;
/**
 * Fin qui (anteprima e miniature) una foto si disegna da una copia ridotta:
 * non si decodifica la foto intera per ogni miniatura.
 */
const PREVIEW_MAX_DPI = 200;
/** Il lato lungo della copia per l'anteprima: basta per un A4 a 200 dpi (circa 17 MB) */
const PREVIEW_LONG_SIDE = 2400;
/** Il lato lungo della copia per le miniature, tenuta per ogni foto aperta (meno di 1 MB) */
const THUMB_LONG_SIDE = 400;
/** Le copie per l'anteprima in memoria, fra tutte le foto aperte: le ultime usate */
const PREVIEW_COPIES = 2;

type Copy = { bitmap: Promise<ImageBitmap>; users: number; dropped: boolean };
const previewCopies = new Map<object, Copy>();
const closeCopy = (c: Copy) => void c.bitmap.then((b) => b.close(), () => undefined);

function dropCopy(key: object) {
  const c = previewCopies.get(key);
  if (!c) return;
  previewCopies.delete(key);
  c.dropped = true;
  if (c.users === 0) closeCopy(c);
}

/**
 * La copia per l'anteprima di una foto, dalla cache delle ultime usate: una
 * copia scartata si chiude solo quando nessuno la sta disegnando (`done`).
 * Esportata per i test.
 */
export function borrowCopy(key: object, make: () => Promise<ImageBitmap>): { bitmap: Promise<ImageBitmap>; done: () => void } {
  let c = previewCopies.get(key);
  if (c) previewCopies.delete(key);
  else {
    const made: Copy = { bitmap: make(), users: 0, dropped: false };
    // Una copia non riuscita non resta in cache: la prossima volta si riprova
    made.bitmap.catch(() => previewCopies.get(key) === made && previewCopies.delete(key));
    c = made;
  }
  previewCopies.set(key, c);
  c.users++;
  for (const k of previewCopies.keys()) {
    if (previewCopies.size <= PREVIEW_COPIES) break;
    dropCopy(k);
  }
  const used = c;
  return {
    bitmap: used.bitmap,
    done: () => {
      used.users--;
      if (used.dropped && used.users === 0) closeCopy(used);
    },
  };
}

/** La foto ridotta a `longSide` pixel di lato lungo (o intera, se è già più piccola) */
async function scaledImage(file: File, size: { width: number; height: number }, longSide: number): Promise<ImageBitmap> {
  const k = Math.min(1, longSide / Math.max(size.width, size.height));
  const b = await openImage(file);
  if (k === 1) return b;
  try {
    return await createImageBitmap(b, { resizeWidth: Math.max(1, Math.round(size.width * k)), resizeHeight: Math.max(1, Math.round(size.height * k)), resizeQuality: "high" });
  } finally {
    b.close();
  }
}

/**
 * Pixel del foglio per unità della sorgente, alla misura vera: per Reale.
 * `perInch` sono le unità della sorgente in un pollice (72 punti, o i dpi della foto).
 */
export function actualScale(dstW: number, widthHmm: number, perInch: number): number {
  return dstW / ((widthHmm / 100 / MM_PER_INCH) * perInch);
}

/**
 * La rotazione automatica (una foto orizzontale su un foglio verticale si
 * gira), più i quarti di giro dell'utente, più mezzo giro per un retro
 * capovolto; poi la pagina entra nel foglio come dice `fit`, sempre centrata.
 * Le rotazioni dell'utente partono da quella automatica: girano quello che
 * l'anteprima mostra. `actual` sono i pixel del foglio per unità della
 * sorgente alla misura vera (actualScale), solo per Reale.
 */
export function placement(srcW: number, srcH: number, dstW: number, dstH: number, look: PageLook = {}, actual = 1): Placement {
  const auto = shouldRotate(srcW, srcH, dstW, dstH) ? 1 : 0;
  const quarters = (((auto + (look.turns ?? 0) + (look.upsideDown ? 2 : 0)) % 4) + 4) % 4;
  const [w, h] = quarters % 2 ? [srcH, srcW] : [srcW, srcH];
  const fit = look.fit ?? "fit";
  const scale = fit === "actual" ? actual : (fit === "fill" ? Math.max : Math.min)(dstW / w, dstH / h);
  const width = w * scale;
  const height = h * scale;
  return { rotation: quarters * 90, scale, rect: { x: (dstW - width) / 2, y: (dstH - height) / 2, width, height } };
}

export const isPdfName = (name: string) => /\.pdf$/i.test(name);

export function isPdf(file: File): boolean {
  return file.type === "application/pdf" || isPdfName(file.name);
}

function isImage(file: File): boolean {
  return IMAGE_TYPES.includes(file.type) || (!file.type.startsWith("image/") && IMAGE_EXTENSIONS.test(file.name));
}

export function isSupported(file: File): boolean {
  return isPdf(file) || isImage(file);
}

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;
export type Context2d = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

function makeCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function context2d(canvas: AnyCanvas): Context2d {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D non disponibile");
  return ctx as Context2d;
}

/** Libera subito la memoria del canvas (un A4 a 300 dpi ne occupa circa 35 MB). */
function release(canvas: AnyCanvas) {
  canvas.width = 0;
  canvas.height = 0;
}

async function encodeJpeg(canvas: AnyCanvas, quality: number): Promise<Blob> {
  const blob =
    typeof HTMLCanvasElement !== "undefined" && canvas instanceof HTMLCanvasElement
      ? await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality))
      : await (canvas as OffscreenCanvas).convertToBlob({ type: "image/jpeg", quality });
  if (!blob) throw new Error("Codifica JPEG non riuscita");
  return blob;
}

/** JPEG sotto `maxBytes`: se pesa troppo riprova con una qualità più bassa. */
async function toJpeg(canvas: AnyCanvas, quality: number, maxBytes: number): Promise<Blob> {
  let q = quality;
  for (;;) {
    const jpeg = await encodeJpeg(canvas, q);
    if (jpeg.size <= maxBytes) return jpeg;
    if (q <= 0.4) throw new Error("La pagina pesa troppo anche alla qualità più bassa");
    q = Math.max(0.4, q - 0.15);
  }
}

/** Disegna la parte scelta della sorgente al suo posto sul foglio. */
function drawPlaced(
  ctx: Context2d,
  source: ImageBitmap,
  p: Placement,
  width: number,
  height: number,
) {
  ctx.imageSmoothingQuality = "high";
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate((p.rotation * Math.PI) / 180);
  ctx.scale(p.scale, p.scale);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  ctx.restore();
}

/** Foglio bianco della misura giusta */
function blankSheet(width: number, height: number) {
  const canvas = makeCanvas(width, height);
  const ctx = context2d(canvas);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  return { canvas, ctx };
}

/**
 * Un foglio disegnato da `draw` e reso come JPEG, con il canvas liberato subito
 * dopo: per i fogli composti (composeSheet.ts).
 */
export async function drawSheet(sheet: SheetOptions, draw: (ctx: Context2d, width: number, height: number) => Promise<void>): Promise<Blob> {
  const { width, height, quality, maxBytes } = sheetSettings(sheet);
  const { canvas, ctx } = blankSheet(width, height);
  try {
    await draw(ctx, width, height);
    return await toJpeg(canvas, quality, maxBytes);
  } finally {
    release(canvas);
  }
}

export function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("Annullato", "AbortError");
}

/** Il file entra nei limiti? Altrimenti il motivo, in parole semplici. */
export function fileProblem(file: File): string | null {
  if (!isSupported(file)) return "PrintDesk stampa PDF e foto (JPEG, PNG, HEIC, WebP). Questo file non lo è.";
  if (file.size > MAX_FILE_BYTES) {
    return `Il file pesa troppo: PrintDesk apre file fino a ${MAX_FILE_BYTES / 1024 / 1024} MB.`;
  }
  return null;
}

export function pagesProblem(pages: number): string | null {
  if (pages < 1) return "Il file non ha pagine da stampare.";
  if (pages > MAX_PAGES) return `Il file ha ${pages} pagine: PrintDesk ne stampa al massimo ${MAX_PAGES} per volta.`;
  return null;
}

/**
 * L'immagine decodificata, se non è enorme. Va chiusa con close().
 * Le dimensioni si leggono prima dall'intestazione (PNG, JPEG, WebP, HEIC):
 * una foto troppo grande si rifiuta senza decodificarla, e un'immagine di cui
 * non si trova la misura non si decodifica affatto.
 */
export async function openImage(file: File): Promise<ImageBitmap> {
  const tooBig = () => new Error(`l'immagine è troppo grande (oltre ${MAX_IMAGE_PIXELS / 1_000_000} megapixel)`);
  const size = await readImageSize(file);
  if (!size) throw new Error("non riesco a leggere le misure dell'immagine: PrintDesk stampa foto JPEG, PNG, HEIC e WebP");
  if (size.width * size.height > MAX_IMAGE_PIXELS) throw tooBig();
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  if (bitmap.width * bitmap.height > MAX_IMAGE_PIXELS) {
    bitmap.close();
    throw tooBig();
  }
  return bitmap;
}

function check(problem: string | null) {
  if (problem) throw new RangeError(problem);
}

/** Un foglio bianco come JPEG: il retro di un fronte/retro con le pagine dispari. */
export async function blankPage(sheet: SheetOptions): Promise<Blob> {
  const { width, height, quality, maxBytes } = sheetSettings(sheet);
  const { canvas } = blankSheet(width, height);
  try {
    return await toJpeg(canvas, quality, maxBytes);
  } finally {
    release(canvas);
  }
}

/** Le pagine del foglio di prova del fronte/retro: due fogli, quattro facce */
export const TEST_SHEET_PAGES = 4;

/**
 * Il foglio di prova del fronte/retro, come documento: su ogni faccia il suo
 * numero, grande, e una freccia verso l'alto della pagina. Due fogli bastano a
 * vedere sia l'ordine dei retro (dietro all'1 c'è il 2 o il 4?) sia il verso.
 */
export function testSheetDocument(): PageDocument {
  return {
    pages: TEST_SHEET_PAGES,
    async render(n, sheet, look, signal) {
      if (!Number.isInteger(n) || n < 1 || n > TEST_SHEET_PAGES) throw new RangeError(`Pagina ${n} fuori dal foglio di prova`);
      throwIfAborted(signal);
      const { width, height, quality, maxBytes } = sheetSettings({ ...sheet, dpi: 150 });
      const { canvas, ctx } = blankSheet(width, height);
      try {
        if (look?.upsideDown) {
          ctx.translate(width, height);
          ctx.rotate(Math.PI);
        }
        const unit = Math.min(width, height) / 10;
        ctx.fillStyle = "#000";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        // La freccia in alto, verso il bordo alto della pagina
        ctx.beginPath();
        ctx.moveTo(width / 2, unit * 0.6);
        ctx.lineTo(width / 2 + unit, unit * 1.8);
        ctx.lineTo(width / 2 - unit, unit * 1.8);
        ctx.closePath();
        ctx.fill();
        ctx.font = `600 ${Math.round(unit * 0.5)}px sans-serif`;
        ctx.fillText("ALTO", width / 2, unit * 2.4);
        ctx.font = `700 ${Math.round(unit * 5)}px sans-serif`;
        ctx.fillText(String(n), width / 2, height / 2);
        ctx.font = `500 ${Math.round(unit * 0.4)}px sans-serif`;
        ctx.fillText("PrintDesk · foglio di prova del fronte/retro", width / 2, height - unit);
        return await toJpeg(canvas, quality, maxBytes);
      } finally {
        release(canvas);
      }
    },
    measure: async () => ({ widthHmm: 21000, heightHmm: 29700 }),
    release() {},
  };
}

type Render = (n: number, sheet: SheetOptions, look?: PageLook, signal?: AbortSignal) => Promise<Blob>;

/** Un documento aperto: il PDF resta caricato finché qualcuno lo usa. */
/** La misura vera di una pagina, in centesimi di millimetro */
export interface PageSize {
  widthHmm: number;
  heightHmm: number;
}

export interface ImagePixels {
  width: number;
  height: number;
  dpi: number;
}

export interface PageDocument {
  readonly pages: number;
  /** I pixel di un'immagine, raddrizzata, e la sua densità; assente per un PDF e per più file insieme */
  readonly pixels?: ImagePixels;
  /** Pagina n (da 1) come JPEG grande quanto il foglio. */
  render: Render;
  /** Quanto è grande la pagina n alla misura vera (Reale) */
  measure(n: number): Promise<PageSize>;
  /** Questo riferimento non serve più: con l'ultimo il documento si chiude. */
  release(): void;
}

/** Quanto è grande una pagina su un foglio composto, in pixel del foglio, e a che risoluzione è il foglio */
export interface DrawSize {
  width: number;
  height: number;
  dpi: number;
}

/**
 * Disegna la pagina n, larga e alta `size`, centrata sull'origine del
 * contesto: chi chiama ha già messo l'origine e la rotazione al loro posto.
 */
type Draw = (n: number, ctx: Context2d, size: DrawSize, signal?: AbortSignal) => Promise<void>;

/** Un file aperto: si può anche disegnare su un foglio composto */
export interface FileDocument extends PageDocument {
  draw: Draw;
}

interface Loaded {
  pages: number;
  pixels?: ImagePixels;
  render: Render;
  draw: Draw;
  measure(n: number): Promise<PageSize>;
  destroy(): void;
}

/**
 * Un file si apre una volta: il conteggio delle pagine (scelta del file) e la
 * stampa usano lo stesso documento, invece di caricare il PDF due volte.
 */
const open = new Map<File, { loaded: Promise<Loaded>; users: number }>();

export async function openDocument(file: File): Promise<FileDocument> {
  let entry = open.get(file);
  if (!entry) {
    entry = { loaded: isPdf(file) ? loadPdf(file) : loadImage(file), users: 0 };
    open.set(file, entry);
  }
  entry.users += 1;
  const mine = entry;
  const drop = () => {
    mine.users -= 1;
    if (mine.users > 0) return;
    if (open.get(file) === mine) open.delete(file);
    void mine.loaded.then((l) => l.destroy(), () => undefined);
  };
  let loaded: Loaded;
  try {
    loaded = await mine.loaded;
  } catch (e) {
    drop();
    throw e;
  }
  let released = false;
  return {
    pages: loaded.pages,
    pixels: loaded.pixels,
    render: (n, sheet, look, signal) => {
      if (released) return Promise.reject(new Error("documento già chiuso"));
      return loaded.render(n, sheet, look, signal);
    },
    draw: (n, ctx, size, signal) => {
      if (released) return Promise.reject(new Error("documento già chiuso"));
      return loaded.draw(n, ctx, size, signal);
    },
    measure: (n) => {
      if (released) return Promise.reject(new Error("documento già chiuso"));
      return loaded.measure(n);
    },
    release: () => {
      if (released) return;
      released = true;
      drop();
    },
  };
}

/**
 * Più documenti come uno solo, uno dopo l'altro: la pagina 1 del secondo
 * segue l'ultima del primo. Si chiudono tutti insieme.
 */
export function joinDocuments(docs: readonly PageDocument[]): PageDocument {
  if (docs.length === 1) return docs[0];
  const pages = docs.reduce((n, d) => n + d.pages, 0);
  return {
    pages,
    render(n, sheet, look, signal) {
      let page = n;
      for (const d of docs) {
        if (page >= 1 && page <= d.pages) return d.render(page, sheet, look, signal);
        page -= d.pages;
      }
      return Promise.reject(new RangeError(`Pagina ${n} fuori dal documento (${pages} pagine)`));
    },
    measure(n) {
      let page = n;
      for (const d of docs) {
        if (page >= 1 && page <= d.pages) return d.measure(page);
        page -= d.pages;
      }
      return Promise.reject(new RangeError(`Pagina ${n} fuori dal documento (${pages} pagine)`));
    },
    release() {
      for (const d of docs) d.release();
    },
  };
}

/** Quanti file si aprono insieme nello stesso documento, al massimo: quante le pagine di una scansione, che arrivano una per file */
export const MAX_FILES = 40;

/** Perché un file non si apre, in parole semplici */
function openProblem(f: File, e: unknown): string {
  if (e instanceof Error && e.name === "PasswordException") {
    return "Questo PDF è protetto da password: PrintDesk non sa ancora aprirlo.";
  }
  const what = isPdf(f) ? "questo PDF" : "questa immagine";
  return `Non riesco ad aprire ${what}${e instanceof Error && e.message ? `: ${e.message}` : "."}`;
}

/** Quello che il documento ha già, quando gli si aggiungono file */
export interface Opened {
  files: number;
  bytes: number;
  pages: number;
}

/** Perché i file, con quelli già aperti, sono troppi o pesano troppo; null se vanno bene */
export function filesProblem(files: readonly File[], before: Omit<Opened, "pages">, maxFiles = MAX_FILES): string | null {
  const count = before.files + files.length;
  if (count > maxFiles) return `Sono ${count} file: PrintDesk ne apre al massimo ${maxFiles} insieme.`;
  const bytes = files.reduce((n, f) => n + f.size, before.bytes);
  if (count > 1 && bytes > MAX_FILE_BYTES) {
    return `I file insieme pesano troppo: PrintDesk ne apre fino a ${MAX_FILE_BYTES / 1024 / 1024} MB in tutto.`;
  }
  return null;
}

/**
 * I file aperti uno dopo l'altro. I limiti contano anche quello che è già
 * aperto (`before`): quanti file e quanto pesano si guarda prima di aprirne
 * uno; le pagine mentre si aprono, così ci si ferma appena sono troppe. Al
 * primo che non va si chiudono quelli già aperti, e l'errore dice perché in
 * parole semplici.
 */
export async function openFiles(files: readonly File[], before: Opened = { files: 0, bytes: 0, pages: 0 }, maxFiles = MAX_FILES): Promise<FileDocument[]> {
  const tooMuch = filesProblem(files, before, maxFiles);
  if (tooMuch) throw new Error(tooMuch);
  const count = before.files + files.length;
  const docs: FileDocument[] = [];
  const fail = (problem: string) => {
    for (const d of docs) d.release();
    return new Error(problem);
  };
  let pages = before.pages;
  for (const f of files) {
    const problem = fileProblem(f);
    if (problem) throw fail(count > 1 ? `${f.name}: ${problem}` : problem);
    let doc: FileDocument;
    try {
      doc = await openDocument(f);
    } catch (e) {
      throw fail(openProblem(f, e));
    }
    docs.push(doc);
    pages += doc.pages;
    if (pages > MAX_PAGES) throw fail(pagesProblem(pages)!);
  }
  const none = pagesProblem(pages);
  if (none) throw fail(none);
  return docs;
}

/** I file aperti come un documento solo (joinDocuments), con gli stessi limiti di openFiles */
export const openDocuments = async (files: readonly File[], before?: Opened): Promise<PageDocument> =>
  joinDocuments(await openFiles(files, before));

function sheetSettings(sheet: SheetOptions) {
  const { dpi = 300, quality = 0.92, maxBytes = PRINTER_MAX_JPEG_BYTES } = sheet;
  return { ...sheetPixels(sheet.widthHmm, sheet.heightHmm, dpi), quality, maxBytes };
}

async function loadImage(file: File): Promise<Loaded> {
  check(fileProblem(file));
  // Un'immagine rotta (o enorme) si scopre subito, non al momento di stampare.
  // Non si tiene decodificata intera: 100 megapixel occupano 400 MB.
  const full = await openImage(file);
  const size = { width: full.width, height: full.height };
  full.close();
  const dpi = (await readImageDpi(file)) ?? PHOTO_DPI;
  // La copia per le miniature, fatta alla prima che serve; quella per l'anteprima sta in previewCopies
  let thumb: Promise<ImageBitmap> | null = null;
  const thumbCopy = () => {
    thumb ??= scaledImage(file, size, THUMB_LONG_SIDE).catch((e: unknown) => {
      thumb = null;
      throw e;
    });
    return thumb;
  };
  const key = {};
  // Chiusa: niente copie nuove, che nessuno chiuderebbe più
  let released = false;
  // La miniatura si chiude quando il documento è chiuso e nessuno la sta disegnando, come le copie per l'anteprima
  let thumbUsers = 0;
  const closeThumb = () => {
    if (released && thumbUsers === 0) void thumb?.then((b) => b.close(), () => undefined);
  };
  /** La foto da disegnare: una miniatura dalla copia piccola, l'anteprima da quella grande, la stampa dalla foto intera */
  const borrow = async (longSide: number, sheetDpi: number): Promise<{ bitmap: ImageBitmap; done: () => void }> => {
    if (longSide <= THUMB_LONG_SIDE) {
      thumbUsers++;
      const done = () => {
        thumbUsers--;
        closeThumb();
      };
      try {
        return { bitmap: await thumbCopy(), done };
      } catch (e) {
        done();
        throw e;
      }
    }
    if (sheetDpi > PREVIEW_MAX_DPI) {
      const bitmap = await openImage(file);
      return { bitmap, done: () => bitmap.close() };
    }
    const copy = borrowCopy(key, () => scaledImage(file, size, PREVIEW_LONG_SIDE));
    try {
      return { bitmap: await copy.bitmap, done: copy.done };
    } catch (e) {
      copy.done();
      throw e;
    }
  };
  const checkOpen = (n: number, signal?: AbortSignal) => {
    if (released) throw new Error("documento già chiuso");
    if (n !== 1) throw new RangeError(`Pagina ${n} fuori dall'immagine`);
    throwIfAborted(signal);
  };
  return {
    pages: 1,
    pixels: { ...size, dpi },
    async render(n, sheet, look, signal) {
      checkOpen(n, signal);
      const { width, height, quality, maxBytes } = sheetSettings(sheet);
      const { bitmap, done } = await borrow(Math.max(width, height), sheet.dpi ?? 300);
      let canvas: AnyCanvas | undefined;
      try {
        const sheetCanvas = blankSheet(width, height);
        canvas = sheetCanvas.canvas;
        const { ctx } = sheetCanvas;
        throwIfAborted(signal);
        // Reale: la misura vera della foto intera, anche disegnando la copia ridotta
        const actual = actualScale(width, sheet.widthHmm, dpi) * (size.width / bitmap.width);
        drawPlaced(ctx, bitmap, placement(bitmap.width, bitmap.height, width, height, look, actual), width, height);
        return await toJpeg(canvas, quality, maxBytes);
      } finally {
        done();
        if (canvas) release(canvas);
      }
    },
    async draw(n, ctx, { width, height, dpi: sheetDpi }, signal) {
      checkOpen(n, signal);
      // Sulla carta sempre dalla foto intera, anche piccola: la copia per le miniature è solo per lo schermo
      const { bitmap, done } = await borrow(sheetDpi > PREVIEW_MAX_DPI ? Infinity : Math.max(width, height), sheetDpi);
      try {
        throwIfAborted(signal);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(bitmap, -width / 2, -height / 2, width, height);
      } finally {
        done();
      }
    },
    async measure(n) {
      if (n !== 1) throw new RangeError(`Pagina ${n} fuori dall'immagine`);
      return { widthHmm: (size.width / dpi) * MM_PER_INCH * 100, heightHmm: (size.height / dpi) * MM_PER_INCH * 100 };
    },
    destroy() {
      released = true;
      closeThumb();
      dropCopy(key);
    },
  };
}

type RenderParams = Parameters<import("pdfjs-dist").PDFPageProxy["render"]>[0];

/** Byte di canvas che pdf.js può usare per un passaggio intermedio (motivi, gruppi). */
const PDF_CANVAS_MAX_BYTES = 256 * 1024 * 1024;

/** La pagina disegnata sul contesto; annullando si ferma pdf.js */
async function renderPage(
  page: import("pdfjs-dist").PDFPageProxy,
  ctx: Context2d,
  viewport: import("pdfjs-dist").PageViewport,
  signal?: AbortSignal,
) {
  // Annullata mentre pdf.js preparava la pagina: il segnale non avviserebbe più
  throwIfAborted(signal);
  const rendering = page.render({ canvasContext: ctx as CanvasRenderingContext2D, viewport } as RenderParams);
  const stop = () => rendering.cancel();
  signal?.addEventListener("abort", stop, { once: true });
  try {
    await rendering.promise;
  } finally {
    signal?.removeEventListener("abort", stop);
  }
  throwIfAborted(signal);
}

async function loadPdf(file: File): Promise<Loaded> {
  check(fileProblem(file));
  // Import dinamico: l'avvio dell'app non paga pdf.js
  const pdfjs = await import("pdfjs-dist");
  const { default: workerUrl } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({
    data,
    // Un'immagine enorme dentro il PDF non si decodifica, come le foto
    maxImageSize: MAX_IMAGE_PIXELS,
    canvasMaxAreaInBytes: PDF_CANVAS_MAX_BYTES,
  });
  let doc: Awaited<typeof task.promise>;
  try {
    doc = await task.promise;
  } catch (e) {
    await task.destroy();
    throw e;
  }
  const checkPage = (n: number) => {
    if (!Number.isInteger(n) || n < 1 || n > doc.numPages) {
      throw new RangeError(`Pagina ${n} fuori dal documento (${doc.numPages} pagine)`);
    }
  };
  return {
    pages: doc.numPages,
    async render(n, sheet, look, signal) {
      checkPage(n);
      throwIfAborted(signal);
      const { width, height, quality, maxBytes } = sheetSettings(sheet);
      const page = await doc.getPage(n);
      // Un canvas solo, il foglio: la pagina ci si disegna sopra già alla
      // misura, posizione e rotazione che deve avere
      const { canvas, ctx } = blankSheet(width, height);
      try {
        // La pagina come si vede (con la sua rotazione) è la sorgente
        const base = page.getViewport({ scale: 1 });
        const p = placement(base.width, base.height, width, height, look, actualScale(width, sheet.widthHmm, PDF_POINTS_PER_INCH));
        const rotation = (page.rotate + p.rotation) % 360;
        // Il centro della pagina va al centro del foglio
        const [px, py] = base.convertToPdfPoint(base.width / 2, base.height / 2);
        const [qx, qy] = page.getViewport({ scale: p.scale, rotation }).convertToViewportPoint(px, py);
        const viewport = page.getViewport({ scale: p.scale, rotation, offsetX: width / 2 - qx, offsetY: height / 2 - qy });
        // Quello che il PDF disegna fuori dalla pagina resta fuori dal foglio
        ctx.beginPath();
        ctx.rect(p.rect.x, p.rect.y, p.rect.width, p.rect.height);
        ctx.clip();
        // Solo il contesto: pdf.js disegna qui, sul thread principale, senza
        // un secondo canvas. La trasformazione sta già nel viewport (offset).
        await renderPage(page, ctx, viewport, signal);
        return await toJpeg(canvas, quality, maxBytes);
      } finally {
        release(canvas);
        page.cleanup();
      }
    },
    async draw(n, ctx, { width, height }, signal) {
      checkPage(n);
      throwIfAborted(signal);
      const page = await doc.getPage(n);
      ctx.save();
      try {
        const base = page.getViewport({ scale: 1 });
        const scale = width / base.width;
        // Una pagina è un foglio bianco: copre quello che ha sotto, e quello che disegna fuori non si vede
        ctx.beginPath();
        ctx.rect(-width / 2, -height / 2, width, height);
        ctx.clip();
        ctx.fillStyle = "#fff";
        ctx.fillRect(-width / 2, -height / 2, width, height);
        // Il contesto è già girato: con l'opzione `transform` di pdf.js un quarto di giro
        // varrebbe scala zero (outputScaleX). Le proporzioni cambiate stanno solo in altezza.
        ctx.scale(1, height / (base.height * scale));
        const viewport = page.getViewport({ scale, offsetX: -width / 2, offsetY: (-base.height * scale) / 2 });
        await renderPage(page, ctx, viewport, signal);
      } finally {
        ctx.restore();
        page.cleanup();
      }
    },
    async measure(n) {
      checkPage(n);
      const { width, height } = (await doc.getPage(n)).getViewport({ scale: 1 });
      const hmm = (MM_PER_INCH * 100) / PDF_POINTS_PER_INCH;
      return { widthHmm: width * hmm, heightHmm: height * hmm };
    },
    destroy: () => void task.destroy(),
  };
}

// ——— Il ritaglio ———

/** La risoluzione a cui si ritaglia una pagina: quella delle scansioni e delle stampe */
export const CROP_DPI = 300;
/** La qualità del JPEG di una pagina ritagliata */
const CROP_QUALITY = 0.92;

/** Una pagina disegnata alla sua misura vera, per il ritaglio */
export interface PageImage {
  jpeg: Blob;
  /** Pixel dell'immagine */
  width: number;
  height: number;
  /** Pixel per pollice: CROP_DPI, o meno se la pagina è enorme (MAX_SHEET_PIXELS) */
  dpi: number;
}

/**
 * La pagina n intera alla sua misura vera, a CROP_DPI: una pagina PDF resa a
 * 300 dpi, una foto con i suoi pixel se è a 300 dpi. La disegna lo stesso
 * codice della stampa, su un foglio grande quanto la pagina. Con `turns` la
 * pagina esce girata di quei quarti in senso orario, sul foglio girato anche lui.
 */
export async function pageImage(doc: PageDocument, n: number, signal?: AbortSignal, turns = 0): Promise<PageImage> {
  const size = await doc.measure(n);
  throwIfAborted(signal);
  const [widthHmm, heightHmm] = turns % 2 ? [size.heightHmm, size.widthHmm] : [size.widthHmm, size.heightHmm];
  const sheet = { widthHmm, heightHmm, dpi: CROP_DPI, quality: 0.95 };
  const { width, height } = sheetPixels(sheet.widthHmm, sheet.heightHmm, CROP_DPI);
  // Sul foglio girato la rotazione automatica fa già un quarto: gli altri li aggiunge `turns`
  const auto = shouldRotate(size.widthHmm, size.heightHmm, width, height) ? 1 : 0;
  const jpeg = await doc.render(n, sheet, { fit: "fit", turns: turns - auto }, signal);
  return { jpeg, width, height, dpi: width / (widthHmm / 100 / MM_PER_INCH) };
}

/**
 * I quarti di giro con cui escono le pagine, per numero di pagina, come le
 * mostra l'anteprima sul foglio `sheet`: una pagina girata dall'utente ha la
 * rotazione automatica più la sua (placement), una non girata esce com'è e
 * non c'è, come una che in tutto torna dritta. Senza foglio l'automatica non c'è.
 */
export async function shownTurns(
  doc: Pick<PageDocument, "measure">,
  turns: Readonly<Record<number, number>>,
  sheet: PageSize | null,
): Promise<Record<number, number>> {
  const out: Record<number, number> = {};
  for (const [key, turn] of Object.entries(turns)) {
    if (turn % 4 === 0) continue;
    const page = Number(key);
    const size = await doc.measure(page);
    const { widthHmm, heightHmm } = sheet ?? size;
    const quarters = placement(size.widthHmm, size.heightHmm, widthHmm, heightHmm, { turns: turn }).rotation / 90;
    if (quarters) out[page] = quarters;
  }
  return out;
}

/** Come si ritaglia: in pixel della pagina già girata di `turns` quarti */
export interface CropSpec {
  /** Quarti di giro in senso orario, prima di tutto il resto */
  turns: number;
  /** Il raddrizzamento in gradi, in senso orario, attorno al centro del rettangolo */
  angle: number;
  /** Il rettangolo da tenere, nella pagina girata e raddrizzata */
  rect: { x: number; y: number; width: number; height: number };
}

/**
 * La densità JFIF del JPEG portata a `dpi` punti per pollice (readImageDpi la
 * legge): la pagina ritagliata conserva la sua misura in millimetri. Senza
 * l'intestazione JFIF se ne aggiunge una.
 */
export async function withJpegDpi(jpeg: Blob, dpi: number): Promise<Blob> {
  const b = new Uint8Array(await jpeg.arrayBuffer());
  const d = Math.max(1, Math.min(65535, Math.round(dpi)));
  if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error("non è un JPEG");
  const jfif = b[2] === 0xff && b[3] === 0xe0 && String.fromCharCode(...b.subarray(6, 11)) === "JFIF\0";
  if (jfif) {
    const out = b.slice();
    out[13] = 1;
    out[14] = d >> 8;
    out[15] = d & 0xff;
    out[16] = d >> 8;
    out[17] = d & 0xff;
    return new Blob([out], { type: "image/jpeg" });
  }
  const app0 = new Uint8Array([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, d >> 8, d & 0xff, d >> 8, d & 0xff, 0x00, 0x00]);
  return new Blob([b.subarray(0, 2), app0, b.subarray(2)], { type: "image/jpeg" });
}

/**
 * Il JPEG della pagina ritagliata: l'immagine della pagina (pageImage) girata,
 * raddrizzata attorno al centro del rettangolo e tagliata al rettangolo, grande
 * quanto il rettangolo, con la densità della pagina.
 */
export async function cropImage(source: ImageBitmap, spec: CropSpec, dpi: number): Promise<Blob> {
  const quarters = ((Math.round(spec.turns) % 4) + 4) % 4;
  const pageW = quarters % 2 ? source.height : source.width;
  const pageH = quarters % 2 ? source.width : source.height;
  const { rect } = spec;
  const width = Math.max(1, Math.round(rect.width));
  const height = Math.max(1, Math.round(rect.height));
  if (width * height > MAX_SHEET_PIXELS) throw new RangeError("il ritaglio è troppo grande");
  const { canvas, ctx } = blankSheet(width, height);
  try {
    ctx.imageSmoothingQuality = "high";
    // Il centro del rettangolo al centro del ritaglio, raddrizzato; poi la pagina girata
    ctx.translate(width / 2, height / 2);
    ctx.rotate((spec.angle * Math.PI) / 180);
    ctx.translate(pageW / 2 - (rect.x + rect.width / 2), pageH / 2 - (rect.y + rect.height / 2));
    ctx.rotate((quarters * Math.PI) / 2);
    ctx.drawImage(source, -source.width / 2, -source.height / 2);
    return await withJpegDpi(await toJpeg(canvas, CROP_QUALITY, PRINTER_MAX_JPEG_BYTES), dpi);
  } finally {
    release(canvas);
  }
}

/**
 * I pixel della foto rimasti nel ritaglio. Il ritaglio si disegna a CROP_DPI:
 * una foto con un'altra densità ne avrebbe di più o di meno di quelli veri.
 */
function cropPixels(photo?: ImagePixels, crop?: ImagePixels): ImagePixels | undefined {
  if (!photo || !crop) return crop ?? photo;
  const scale = photo.dpi / crop.dpi;
  return { width: Math.round(crop.width * scale), height: Math.round(crop.height * scale), dpi: photo.dpi };
}

/**
 * Il documento con alcune pagine sostituite da quelle ritagliate (documenti di
 * una pagina sola, aperti da un JPEG). Chiuderlo chiude anche quelle.
 */
export function withCrops(doc: PageDocument, crops: Readonly<Record<number, PageDocument>>): PageDocument {
  const at = (n: number): PageDocument | null => crops[n] ?? null;
  return {
    pages: doc.pages,
    pixels: doc.pages === 1 ? cropPixels(doc.pixels, at(1)?.pixels) : undefined,
    render: (n, sheet, look, signal) => at(n)?.render(1, sheet, look, signal) ?? doc.render(n, sheet, look, signal),
    measure: (n) => at(n)?.measure(1) ?? doc.measure(n),
    release() {
      doc.release();
      for (const c of Object.values(crops)) c.release();
    },
  };
}

/** Il documento di una stampa: i file, con le pagine ritagliate al loro posto */
export async function openWithCrops(files: readonly File[], crops: Readonly<Record<number, File>>): Promise<PageDocument> {
  const doc = await openDocuments(files);
  const opened: Record<number, PageDocument> = {};
  try {
    for (const [page, file] of Object.entries(crops)) opened[Number(page)] = await openDocument(file);
  } catch (e) {
    doc.release();
    for (const c of Object.values(opened)) c.release();
    throw e;
  }
  return withCrops(doc, opened);
}

/**
 * Una pagina ritagliata come va alla stampante con Adatta: il suo JPEG alla
 * sua misura (la stampante lo adatta al foglio, print-scaling "fit"), girato
 * come lo girerebbe l'anteprima (rotazione automatica, quarti dell'utente, retro capovolto).
 */
export async function croppedForPrint(file: File, sheet: SheetOptions, look: PageLook = {}): Promise<Blob> {
  const size = await readImageSize(file);
  if (!size) throw new Error("la pagina ritagliata non si legge");
  const { rotation } = placement(size.width, size.height, sheet.widthHmm, sheet.heightHmm, { ...look, fit: "fit" });
  if (rotation === 0) return file;
  const bitmap = await openImage(file);
  const [width, height] = rotation % 180 ? [bitmap.height, bitmap.width] : [bitmap.width, bitmap.height];
  const { canvas, ctx } = blankSheet(width, height);
  try {
    drawPlaced(ctx, bitmap, { rotation, scale: 1, rect: { x: 0, y: 0, width, height } }, width, height);
    const { quality, maxBytes } = sheetSettings(sheet);
    return await toJpeg(canvas, quality, maxBytes);
  } finally {
    bitmap.close();
    release(canvas);
  }
}
