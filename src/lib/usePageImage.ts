// Una pagina del documento aperto com'è sul foglio scelto, per le miniature e
// l'anteprima: la disegna lo stesso codice della stampa (PageDocument.render),
// così quello che si vede è quello che esce.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PageDocument, PageLook, SheetOptions } from "./pages";
import { createQueue } from "./queue";

/** Le miniature si disegnano una alla volta: pdf.js lavora sul thread della finestra */
const queued = createQueue();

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

type DrawImage = (signal: AbortSignal) => Promise<Blob>;

/**
 * L'indirizzo dell'immagine che fa `draw`, o null finché non è pronta (resta
 * la precedente mentre si ridisegna). Si ridisegna quando cambia `draw`: va
 * tenuta con useCallback o useMemo. null: per ora non si disegna. `gone`: non
 * c'è più niente da mostrare, e l'immagine vecchia se ne va.
 */
export function useDrawnImage(draw: DrawImage | null, { inQueue = false, gone = false }: { inQueue?: boolean; gone?: boolean } = {}): string | null {
  const [url, setUrl] = useState<string | null>(null);
  // L'immagine mostrata si libera quando arriva quella nuova (niente lampo
  // bianco mentre si ridisegna), o quando non c'è più
  const shown = useRef<string | null>(null);
  const show = useCallback((next: string | null) => {
    const old = shown.current;
    shown.current = next;
    setUrl(next);
    if (old && old !== next) URL.revokeObjectURL(old);
  }, []);

  useEffect(() => {
    if (!draw) return;
    const ctrl = new AbortController();
    const start = () => (ctrl.signal.aborted ? Promise.reject(ctrl.signal.reason) : draw(ctrl.signal));
    (inQueue ? queued(start) : start())
      .then((blob) => {
        if (!ctrl.signal.aborted) show(URL.createObjectURL(blob));
      })
      // Una pagina che non si disegna resta bianca: l'errore vero arriva con la stampa
      .catch(() => undefined);
    return () => ctrl.abort(new DOMException("Non serve più", "AbortError"));
  }, [draw, inQueue, show]);

  useEffect(() => {
    if (gone) show(null);
  }, [gone, show]);
  useEffect(() => () => show(null), [show]);

  return url;
}

/** L'indirizzo dell'immagine della pagina, come useDrawnImage; chiuso il documento, niente immagini vecchie */
export function usePageImage({ doc, page, sheet, look, dpi, inQueue = false, enabled = true }: PageImageRequest): string | null {
  const { widthHmm = 0, heightHmm = 0 } = sheet ?? {};
  const { fit, turns, upsideDown } = look;
  const draw = useMemo<DrawImage | null>(
    () =>
      doc && page !== null && widthHmm && enabled
        ? (signal) => doc.render(page, { widthHmm, heightHmm, dpi, quality: 0.8 }, { fit, turns, upsideDown }, signal)
        : null,
    [doc, page, widthHmm, heightHmm, fit, turns, upsideDown, dpi, enabled],
  );
  return useDrawnImage(draw, { inQueue, gone: !doc });
}
