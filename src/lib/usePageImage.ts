// Una pagina del documento aperto com'è sul foglio scelto, per le miniature e
// l'anteprima: la disegna lo stesso codice della stampa (PageDocument.render),
// così quello che si vede è quello che esce.
import { useCallback, useEffect, useRef, useState } from "react";
import type { PageDocument, PageLook, SheetOptions } from "./pages";

/** Le miniature si disegnano una alla volta: pdf.js lavora sul thread della finestra */
let queue: Promise<unknown> = Promise.resolve();
function queued<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(job, job);
  queue = next.catch(() => undefined);
  return next;
}

export interface PageImageRequest {
  doc: PageDocument | null;
  page: number | null;
  sheet: Pick<SheetOptions, "widthHmm" | "heightHmm"> | null;
  look: PageLook;
  dpi: number;
  /** In coda con le altre miniature, invece che subito (l'anteprima) */
  inQueue?: boolean;
  /** false: non serve ancora (fuori dalla vista) */
  enabled?: boolean;
}

/** L'indirizzo dell'immagine, o null finché non è pronta (resta la precedente mentre si ridisegna) */
export function usePageImage({ doc, page, sheet, look, dpi, inQueue = false, enabled = true }: PageImageRequest): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const { widthHmm = 0, heightHmm = 0 } = sheet ?? {};
  const { fit, turns, upsideDown } = look;
  // L'immagine mostrata si libera quando arriva quella nuova (niente lampo
  // bianco mentre si ridisegna), o quando la pagina non c'è più
  const shown = useRef<string | null>(null);
  const show = useCallback((next: string | null) => {
    const old = shown.current;
    shown.current = next;
    setUrl(next);
    if (old && old !== next) URL.revokeObjectURL(old);
  }, []);

  useEffect(() => {
    if (!doc || page === null || !widthHmm || !enabled) return;
    const ctrl = new AbortController();
    const draw = () =>
      ctrl.signal.aborted
        ? Promise.reject(ctrl.signal.reason)
        : doc.render(page, { widthHmm, heightHmm, dpi, quality: 0.8 }, { fit, turns, upsideDown }, ctrl.signal);
    (inQueue ? queued(draw) : draw())
      .then((blob) => {
        if (!ctrl.signal.aborted) show(URL.createObjectURL(blob));
      })
      // Una pagina che non si disegna resta bianca: l'errore vero arriva con la stampa
      .catch(() => undefined);
    return () => ctrl.abort(new DOMException("Non serve più", "AbortError"));
  }, [doc, page, widthHmm, heightHmm, fit, turns, upsideDown, dpi, inQueue, enabled, show]);

  // Chiuso il documento, niente immagini vecchie
  useEffect(() => {
    if (!doc) show(null);
  }, [doc, show]);
  useEffect(() => () => show(null), [show]);

  return url;
}
