// Trasforma le pagine di un PDF o di un'immagine in JPEG della misura del foglio:
// la stampante non legge i PDF e accetta un solo documento per lavoro.

import { IMAGE_EXTENSIONS, IMAGE_TYPES, readImageSize } from "./imageSize";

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

/** La sorgente adattata dentro la destinazione (contain), centrata. Non ruota. */
export function fitRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): { x: number; y: number; width: number; height: number } {
  const scale = Math.min(dstW / srcW, dstH / srcH);
  const width = srcW * scale;
  const height = srcH * scale;
  return { x: (dstW - width) / 2, y: (dstH - height) / 2, width, height };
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

function makeCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function context2d(canvas: AnyCanvas): OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D non disponibile");
  return ctx as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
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

/** Disegna la sorgente adattata al foglio, ruotandola se serve. */
function drawFitted(
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  width: number,
  height: number,
) {
  ctx.imageSmoothingQuality = "high";
  if (!shouldRotate(srcW, srcH, width, height)) {
    const r = fitRect(srcW, srcH, width, height);
    ctx.drawImage(source, r.x, r.y, r.width, r.height);
    return;
  }
  // Ruotata di 90° in senso orario: la larghezza della sorgente va in verticale
  const r = fitRect(srcH, srcW, width, height);
  ctx.save();
  ctx.translate(r.x + r.width / 2, r.y + r.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(source, -r.height / 2, -r.width / 2, r.height, r.width);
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

function throwIfAborted(signal?: AbortSignal) {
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

/** Un documento aperto: il PDF resta caricato finché qualcuno lo usa. */
export interface PageDocument {
  readonly pages: number;
  /** Pagina n (da 1) come JPEG grande quanto il foglio. */
  render(n: number, sheet: SheetOptions, signal?: AbortSignal): Promise<Blob>;
  /** Questo riferimento non serve più: con l'ultimo il documento si chiude. */
  release(): void;
}

interface Loaded {
  pages: number;
  render(n: number, sheet: SheetOptions, signal?: AbortSignal): Promise<Blob>;
  destroy(): void;
}

/**
 * Un file si apre una volta: il conteggio delle pagine (scelta del file) e la
 * stampa usano lo stesso documento, invece di caricare il PDF due volte.
 */
const open = new Map<File, { loaded: Promise<Loaded>; users: number }>();

export async function openDocument(file: File): Promise<PageDocument> {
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
    render: (n, sheet, signal) => {
      if (released) return Promise.reject(new Error("documento già chiuso"));
      return loaded.render(n, sheet, signal);
    },
    release: () => {
      if (released) return;
      released = true;
      drop();
    },
  };
}

function sheetSettings(sheet: SheetOptions) {
  const { dpi = 300, quality = 0.92, maxBytes = PRINTER_MAX_JPEG_BYTES } = sheet;
  return { ...sheetPixels(sheet.widthHmm, sheet.heightHmm, dpi), quality, maxBytes };
}

async function loadImage(file: File): Promise<Loaded> {
  check(fileProblem(file));
  // Un'immagine rotta (o enorme) si scopre subito, non al momento di stampare.
  // Non si tiene decodificata: 100 megapixel occupano 400 MB.
  (await openImage(file)).close();
  return {
    pages: 1,
    async render(n, sheet, signal) {
      if (n !== 1) throw new RangeError(`Pagina ${n} fuori dall'immagine`);
      throwIfAborted(signal);
      const { width, height, quality, maxBytes } = sheetSettings(sheet);
      const bitmap = await openImage(file);
      const { canvas, ctx } = blankSheet(width, height);
      try {
        throwIfAborted(signal);
        drawFitted(ctx, bitmap, bitmap.width, bitmap.height, width, height);
        return await toJpeg(canvas, quality, maxBytes);
      } finally {
        bitmap.close();
        release(canvas);
      }
    },
    destroy() {},
  };
}

type RenderParams = Parameters<import("pdfjs-dist").PDFPageProxy["render"]>[0];

/** Byte di canvas che pdf.js può usare per un passaggio intermedio (motivi, gruppi). */
const PDF_CANVAS_MAX_BYTES = 256 * 1024 * 1024;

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
  return {
    pages: doc.numPages,
    async render(n, sheet, signal) {
      if (!Number.isInteger(n) || n < 1 || n > doc.numPages) {
        throw new RangeError(`Pagina ${n} fuori dal documento (${doc.numPages} pagine)`);
      }
      throwIfAborted(signal);
      const { width, height, quality, maxBytes } = sheetSettings(sheet);
      const page = await doc.getPage(n);
      // Un canvas solo, il foglio: la pagina ci si disegna sopra già alla
      // misura, posizione e rotazione che deve avere
      const { canvas, ctx } = blankSheet(width, height);
      try {
        const base = page.getViewport({ scale: 1 });
        const rotation = (page.rotate + (shouldRotate(base.width, base.height, width, height) ? 90 : 0)) % 360;
        const turned = page.getViewport({ scale: 1, rotation });
        const r = fitRect(turned.width, turned.height, width, height);
        const viewport = page.getViewport({ scale: r.width / turned.width, rotation, offsetX: r.x, offsetY: r.y });
        // Quello che il PDF disegna fuori dalla pagina resta fuori dal foglio
        ctx.beginPath();
        ctx.rect(r.x, r.y, r.width, r.height);
        ctx.clip();
        // Solo il contesto: pdf.js disegna qui, sul thread principale, senza
        // un secondo canvas. La trasformazione sta già nel viewport (offset).
        const rendering = page.render({ canvasContext: ctx as CanvasRenderingContext2D, viewport } as RenderParams);
        const stop = () => rendering.cancel();
        signal?.addEventListener("abort", stop, { once: true });
        try {
          await rendering.promise;
        } finally {
          signal?.removeEventListener("abort", stop);
        }
        throwIfAborted(signal);
        return await toJpeg(canvas, quality, maxBytes);
      } finally {
        release(canvas);
        page.cleanup();
      }
    },
    destroy: () => void task.destroy(),
  };
}
