// Un foglio composto disegnato come JPEG. Lo stesso codice per l'anteprima e per la stampa: cambiano solo la parte
// di foglio, la risoluzione e il verso, così quello che si vede è quello che esce.
import { sheetSize, usedSources, type Composition, type CompositionSheet, type Placed } from "./composition";
import type { Rect, Size } from "./crop";
import { WHOLE } from "./elementCrop";
import { drawSheet, openDocument, throwIfAborted, type FileDocument, type PageDocument, type SheetOptions } from "./pages";

export interface SheetView extends Pick<SheetOptions, "dpi" | "quality" | "maxBytes"> {
  /** La parte di foglio da disegnare, in millimetri: tutto a video, l'area stampabile (printableArea) sulla carta */
  area: Rect;
  /** Quarti di giro in senso orario del foglio sulla pagina: uno per stampare un foglio in orizzontale */
  turns?: number;
}

/**
 * La parte `crop` della pagina, larga e alta `size` pixel intorno all'origine
 * del contesto: si disegna la pagina intera, e quello che sta fuori non si vede.
 */
export async function drawElement(
  ctx: Parameters<FileDocument["draw"]>[1],
  doc: FileDocument,
  { page, crop }: Pick<Placed, "page" | "crop">,
  { width, height, dpi }: Size & { dpi: number },
  signal?: AbortSignal,
): Promise<void> {
  const part = crop ?? WHOLE;
  const whole = { width: width / part.width, height: height / part.height, dpi };
  ctx.save();
  try {
    if (crop) {
      ctx.beginPath();
      ctx.rect(-width / 2, -height / 2, width, height);
      ctx.clip();
      ctx.translate((0.5 - part.x - part.width / 2) * whole.width, (0.5 - part.y - part.height / 2) * whole.height);
    }
    await doc.draw(page, ctx, whole, signal);
  } finally {
    ctx.restore();
  }
}

/**
 * Gli elementi del foglio, dal fondo alla cima, ciascuno al suo posto. Una
 * sorgente alla volta: ogni foto si chiude prima di aprire la prossima.
 */
export async function composeSheet(
  sheet: CompositionSheet,
  sources: ReadonlyMap<string, FileDocument>,
  { area, turns = 0, dpi = 300, quality, maxBytes }: SheetView,
  signal?: AbortSignal,
): Promise<Blob> {
  // Vale anche per NaN: un'area vuota darebbe un'immagine senza pixel
  if (!(area.width > 0 && area.height > 0)) throw new RangeError("il foglio non ha un'area da disegnare");
  const [across, down] = turns % 2 ? [area.height, area.width] : [area.width, area.height];
  return drawSheet({ widthHmm: across * 100, heightHmm: down * 100, dpi, quality, maxBytes }, async (ctx, width, height) => {
    const perMm = width / across;
    for (const e of sheet.elements) {
      throwIfAborted(signal);
      const source = sources.get(e.source);
      if (!source) throw new Error("manca il file di un elemento del foglio");
      ctx.save();
      try {
        ctx.translate(width / 2, height / 2);
        ctx.rotate((turns * Math.PI) / 2);
        ctx.translate((e.cx - area.x - area.width / 2) * perMm, (e.cy - area.y - area.height / 2) * perMm);
        ctx.rotate((e.angle * Math.PI) / 180);
        await drawElement(ctx, source, e, { width: e.width * perMm, height: e.height * perMm, dpi }, signal);
      } finally {
        ctx.restore();
      }
    }
  });
}

/**
 * I fogli composti come documento da stampare: la pagina n è il foglio n, sulla
 * sola area che la stampante raggiunge (`area`, che per un retro capovolto ha i
 * margini scambiati). I file si riaprono: la stampa va avanti anche se intanto
 * la schermata li chiude.
 */
export async function openSheets(
  composition: Composition,
  files: ReadonlyMap<string, File>,
  area: (upsideDown: boolean) => Rect,
): Promise<PageDocument> {
  const { sheets, landscape } = composition;
  const { width, height } = sheetSize(composition);
  const docs = new Map<string, FileDocument>();
  const release = () => {
    for (const doc of docs.values()) doc.release();
    docs.clear();
  };
  try {
    for (const id of usedSources(composition)) {
      const file = files.get(id);
      if (!file) throw new Error("manca il file di un elemento del foglio");
      docs.set(id, await openDocument(file));
    }
  } catch (e) {
    release();
    throw e;
  }
  return {
    pages: sheets.length,
    async render(n, { dpi, quality, maxBytes }, look, signal) {
      const sheet = sheets[n - 1];
      if (!sheet) throw new RangeError(`Foglio ${n} fuori dalla composizione`);
      const upsideDown = !!look?.upsideDown;
      // In orizzontale il foglio esce girato di un quarto (printableArea), capovolto di altri due
      return composeSheet(sheet, docs, { area: area(upsideDown), turns: (landscape ? 1 : 0) + (upsideDown ? 2 : 0), dpi, quality, maxBytes }, signal);
    },
    measure: async () => ({ widthHmm: width * 100, heightHmm: height * 100 }),
    release,
  };
}
