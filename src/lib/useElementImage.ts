// L'immagine di un elemento del foglio da comporre, disegnata dallo stesso codice della stampa (FileDocument.draw).
// Sta in un canvas suo, che la finestra sposta, gira e allarga: durante un gesto non si ridisegna niente.
import { useEffect, useRef, type RefObject } from "react";
import { drawElement } from "./composeSheet";
import type { Rect } from "./crop";
import { WHOLE } from "./elementCrop";
import type { FileDocument } from "./pages";
import { createQueue } from "./queue";

/** Un elemento alla volta: ogni foto si decodifica intera, e venti insieme occuperebbero gigabyte */
const queued = createQueue();

/** A gradini: ingrandendo un poco l'immagine non si ridisegna */
const LONG_SIDES = [128, 256, 512, 1024, 2048];
/** Sotto i dpi della stampa: una foto si disegna dalla sua copia ridotta (pages.ts) */
const SCREEN_DPI = 96;

/**
 * Il canvas da mostrare largo e alto quanto l'elemento; finché l'immagine non
 * è pronta è largo zero. `longSide`: i pixel dello schermo che occupa il lato
 * lungo. Le proporzioni `ratio` sono quelle del momento: se poi cambiano
 * l'immagine si allarga, come farà la stampa.
 *
 * Con `crop` si disegna solo quella parte, e il canvas si mette al suo posto
 * dentro il riquadro della pagina intera che lo contiene: cambiando ritaglio
 * l'immagine di prima resta dov'era, finché non arriva quella nuova.
 */
export function useElementImage(doc: FileDocument | undefined, page: number, longSide: number, ratio: number, crop?: Rect): RefObject<HTMLCanvasElement | null> {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shape = useRef(ratio);
  shape.current = ratio;
  const long = LONG_SIDES.find((n) => n >= longSide) ?? LONG_SIDES[LONG_SIDES.length - 1];

  const inPage = crop !== undefined;
  const { x, y, width: across, height: down } = crop ?? WHOLE;

  useEffect(() => {
    if (!doc) return;
    const ctrl = new AbortController();
    const wide = shape.current >= 1;
    const width = Math.max(1, Math.round(wide ? long : long * shape.current));
    const height = Math.max(1, Math.round(wide ? long / shape.current : long));
    // Si disegna a parte, e si mostra intero: quella di prima resta finché la nuova non è pronta
    const fresh = document.createElement("canvas");
    const draw = async () => {
      // Arrivato il suo turno può non servire più
      if (ctrl.signal.aborted) return;
      fresh.width = width;
      fresh.height = height;
      const ctx = fresh.getContext("2d");
      if (!ctx) return;
      ctx.translate(width / 2, height / 2);
      const part = { x, y, width: across, height: down };
      await drawElement(ctx, doc, { page, crop: across < 1 || down < 1 ? part : undefined }, { width, height, dpi: SCREEN_DPI }, ctrl.signal);
      const shown = canvas.current;
      if (ctrl.signal.aborted || !shown) return;
      shown.width = width;
      shown.height = height;
      shown.getContext("2d")?.drawImage(fresh, 0, 0);
      if (inPage) Object.assign(shown.style, { left: `${x * 100}%`, top: `${y * 100}%`, width: `${across * 100}%`, height: `${down * 100}%` });
    };
    void queued(draw)
      // Una pagina che non si disegna resta vuota: l'errore vero arriva con la stampa
      .catch(() => undefined)
      .finally(() => {
        fresh.width = 0;
        fresh.height = 0;
      });
    return () => ctrl.abort(new DOMException("Non serve più", "AbortError"));
  }, [doc, page, long, inPage, x, y, across, down]);

  return canvas;
}
