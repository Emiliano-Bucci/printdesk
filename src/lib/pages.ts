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

/** Come va la pagina sul foglio, oltre all'adattamento automatico */
export interface PageLook {
  /** Riempie il foglio (senza bordi): quello che avanza si taglia, invece di lasciare bande bianche */
  fill?: boolean;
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

/**
 * La rotazione automatica (una foto orizzontale su un foglio verticale si
 * gira), più mezzo giro per un retro capovolto; poi la pagina si adatta al
 * foglio, intera (contain) o riempiendolo (fill), sempre centrata.
 */
export function placement(srcW: number, srcH: number, dstW: number, dstH: number, look: PageLook = {}): Placement {
  const quarters = ((shouldRotate(srcW, srcH, dstW, dstH) ? 1 : 0) + (look.upsideDown ? 2 : 0)) % 4;
  const [w, h] = quarters % 2 ? [srcH, srcW] : [srcW, srcH];
  const scale = (look.fill ? Math.max : Math.min)(dstW / w, dstH / h);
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

/** Disegna la parte scelta della sorgente al suo posto sul foglio. */
function drawPlaced(
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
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
    release() {},
  };
}

type Render = (n: number, sheet: SheetOptions, look?: PageLook, signal?: AbortSignal) => Promise<Blob>;

/** Un documento aperto: il PDF resta caricato finché qualcuno lo usa. */
export interface PageDocument {
  readonly pages: number;
  /** Pagina n (da 1) come JPEG grande quanto il foglio. */
  render: Render;
  /** Questo riferimento non serve più: con l'ultimo il documento si chiude. */
  release(): void;
}

interface Loaded {
  pages: number;
  render: Render;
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
    render: (n, sheet, look, signal) => {
      if (released) return Promise.reject(new Error("documento già chiuso"));
      return loaded.render(n, sheet, look, signal);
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
    async render(n, sheet, look, signal) {
      if (n !== 1) throw new RangeError(`Pagina ${n} fuori dall'immagine`);
      throwIfAborted(signal);
      const { width, height, quality, maxBytes } = sheetSettings(sheet);
      const bitmap = await openImage(file);
      const { canvas, ctx } = blankSheet(width, height);
      try {
        throwIfAborted(signal);
        drawPlaced(ctx, bitmap, placement(bitmap.width, bitmap.height, width, height, look), width, height);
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
        const p = placement(base.width, base.height, width, height, look);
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
