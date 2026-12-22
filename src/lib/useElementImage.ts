// L'immagine di un elemento del foglio da comporre, disegnata dallo stesso codice della stampa (FileDocument.draw).
// Sta in un canvas suo, che la finestra sposta, gira e allarga: durante un gesto non si ridisegna niente.
import { useEffect, useRef, type RefObject } from "react";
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
 */
export function useElementImage(doc: FileDocument | undefined, page: number, longSide: number, ratio: number): RefObject<HTMLCanvasElement | null> {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shape = useRef(ratio);
  shape.current = ratio;
  const long = LONG_SIDES.find((n) => n >= longSide) ?? LONG_SIDES[LONG_SIDES.length - 1];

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
      await doc.draw(page, ctx, { width, height, dpi: SCREEN_DPI }, ctrl.signal);
      const shown = canvas.current;
      if (ctrl.signal.aborted || !shown) return;
      shown.width = width;
      shown.height = height;
      shown.getContext("2d")?.drawImage(fresh, 0, 0);
    };
    void queued(draw)
      // Una pagina che non si disegna resta vuota: l'errore vero arriva con la stampa
      .catch(() => undefined)
      .finally(() => {
        fresh.width = 0;
        fresh.height = 0;
      });
    return () => ctrl.abort(new DOMException("Non serve più", "AbortError"));
  }, [doc, page, long]);

  return canvas;
}
