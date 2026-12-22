// Un foglio composto disegnato come JPEG. Lo stesso codice per l'anteprima e per la stampa: cambiano solo la parte
// di foglio, la risoluzione e il verso, così quello che si vede è quello che esce.
import type { CompositionSheet } from "./composition";
import type { Rect } from "./crop";
import { drawSheet, throwIfAborted, type FileDocument, type SheetOptions } from "./pages";

export interface SheetView extends Pick<SheetOptions, "dpi" | "quality" | "maxBytes"> {
  /** La parte di foglio da disegnare, in millimetri: tutto a video, l'area stampabile (printableArea) sulla carta */
  area: Rect;
  /** Quarti di giro in senso orario del foglio sulla pagina: uno per stampare un foglio in orizzontale */
  turns?: number;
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
        await source.draw(e.page, ctx, { width: e.width * perMm, height: e.height * perMm, dpi }, signal);
      } finally {
        ctx.restore();
      }
    }
  });
}
