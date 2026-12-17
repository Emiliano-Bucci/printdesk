// L'anteprima dell'editor (design/proposte-ux/b2-editor-stampa.html): la
// pagina sul foglio scelto, disegnata come uscirà, con il margine che la
// stampante non raggiunge. Sopra: Ritaglia, la rotazione e come
// sta la pagina sul foglio; sotto: quale pagina si vede e lo zoom.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Crop, Minus, Plus, RotateCcw, RotateCw } from "lucide-react";
import { css } from "../../../styled-system/css";
import { Segmented } from "../../components/Segmented";
import { FITS, placement, type Fit, type PageDocument, type PageSize } from "../../lib/pages";
import { mediaShort, type MediaChoice } from "../../lib/printOptions";
import { usePageImage } from "../../lib/usePageImage";
import { Spinner } from "../../ui";

const FIT_LABELS: Record<Fit, string> = { fit: "Adatta al foglio", actual: "Reale", fill: "Riempi" };

/** Il margine che una stampante con i bordi non raggiunge, in millimetri (quello comune) */
const MARGIN_MM = 3;
const CSS_PX_PER_MM = 96 / 25.4;
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 2;
const ZOOM_STEP = 0.1;

interface Props {
  doc: PageDocument | null;
  /** Le pagine da stampare, in ordine: si sfogliano quelle */
  order: readonly number[];
  /** La pagina che si vede */
  page: number | null;
  onPage: (page: number) => void;
  media: MediaChoice | null;
  borderless: boolean;
  /** Come sta la pagina, già con il senza bordi (effectiveFit) */
  fit: Fit;
  onFit: (fit: Fit) => void;
  turns: Readonly<Record<number, number>>;
  onRotate: (page: number, by: 1 | -1) => void;
  /** Durante la stampa e sul suo risultato: si guarda, non si cambia */
  locked: boolean;
  /** La stampa va avanti e l'anteprima segue il foglio in lavorazione: niente frecce */
  following: boolean;
  /** Apre il ritaglio della pagina */
  onCrop?: (page: number) => void;
}

/** Alla misura vera la pagina esce dal foglio (mezzo millimetro di tolleranza) */
function overflows(size: PageSize, media: MediaChoice, turns: number | undefined): boolean {
  const { rect } = placement(size.widthHmm, size.heightHmm, media.widthHmm, media.heightHmm, { fit: "actual", turns }, 1);
  return rect.width > media.widthHmm + 50 || rect.height > media.heightHmm + 50;
}

export function Preview({ doc, order, page, onPage, media, borderless, fit, onFit, turns, onRotate, locked, following, onCrop }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => setArea({ w: el.clientWidth, h: el.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // null: il foglio intero nello spazio che c'è
  const [chosenZoom, setZoom] = useState<number | null>(null);
  const sheetW = (media?.widthHmm ?? 21000) / 100;
  const sheetH = (media?.heightHmm ?? 29700) / 100;
  const fitZoom = area ? Math.max(ZOOM_MIN, Math.min(1, (area.w - 64) / (sheetW * CSS_PX_PER_MM), (area.h - 64) / (sheetH * CSS_PX_PER_MM))) : 0.5;
  const zoom = chosenZoom ?? fitZoom;
  const scale = zoom * CSS_PX_PER_MM;
  // Abbastanza punti per lo schermo, a gradini: lo zoom non ridisegna a ogni clic
  const dpr = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
  // Durante la stampa la pagina si guarda appena: un disegno leggero, che non
  // rubi tempo a quello del foglio che va alla stampante
  const dpi = locked ? 72 : ([72, 110, 150, 200].find((d) => d >= 96 * zoom * dpr) ?? 200);

  const pageTurns = page === null ? undefined : turns[page];
  const url = usePageImage({ doc, page, sheet: media, look: { fit, turns: pageTurns }, dpi });

  // Reale: se la pagina è più grande del foglio lo si dice, se ne stampa il centro
  const [natural, setNatural] = useState<{ doc: PageDocument; page: number; size: PageSize } | null>(null);
  useEffect(() => {
    if (!doc || page === null || fit !== "actual") return;
    let live = true;
    doc.measure(page).then(
      (size) => live && setNatural({ doc, page, size }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [doc, page, fit]);
  const tooBig =
    fit === "actual" && !!media && natural?.doc === doc && natural.page === page && overflows(natural.size, media, pageTurns);

  const at = page === null ? -1 : order.indexOf(page);
  // Si annuncia la pagina solo quando la cambia chi usa le frecce
  const [stepped, setStepped] = useState(false);
  const step = (by: number) => {
    const next = order[at + by];
    setStepped(true);
    if (next !== undefined) onPage(next);
  };
  const zoomBy = (by: number) => setZoom(Math.round(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom + by)) * 100) / 100);

  return (
    <section aria-label="Anteprima" className={css({ position: "relative", display: "flex", flexDirection: "column", minW: 0, minH: 0, bg: "zone" })}>
      <div role="toolbar" aria-label="Pagina sul foglio" className={toolbar}>
        <button
          type="button"
          className={toolButton}
          disabled={locked || page === null || !doc || !onCrop}
          onClick={() => page !== null && onCrop?.(page)}
        >
          <Crop size={17} strokeWidth={2} aria-hidden="true" />
          Ritaglia
        </button>
        <span className={css({ w: "1px", h: "24px", bg: "divider" })} />
        <button
          type="button"
          className={iconButton}
          aria-label="Ruota a sinistra"
          disabled={locked || page === null}
          onClick={() => page !== null && onRotate(page, -1)}
        >
          <RotateCcw size={18} strokeWidth={2} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={iconButton}
          aria-label="Ruota a destra"
          disabled={locked || page === null}
          onClick={() => page !== null && onRotate(page, 1)}
        >
          <RotateCw size={18} strokeWidth={2} aria-hidden="true" />
        </button>
        <span className={css({ flex: 1 })} />
        <div className={css({ w: "330px" })}>
          <Segmented<Fit>
            label="Come sta la pagina sul foglio"
            hideLabel
            value={fit}
            disabled={locked}
            options={FITS.map((f) => ({
              value: f,
              label: FIT_LABELS[f],
              // Senza bordi la pagina copre tutto il foglio: adattarla lascerebbe le strisce bianche
              disabled: borderless && f === "fit",
              title: borderless && f === "fit" ? "Senza bordi la pagina riempie il foglio" : undefined,
            }))}
            onChange={onFit}
          />
        </div>
      </div>

      <div ref={stage} className={css({ flex: 1, minH: 0, overflow: "auto", display: "flex", p: "32px" })}>
        <div
          className={css({ position: "relative", m: "auto", flexShrink: 0, bg: "paper", boxShadow: "paper", overflow: "hidden" })}
          // Durante la stampa la pagina passa in secondo piano: conta il pannello
          style={{ width: sheetW * scale, height: sheetH * scale, opacity: locked ? 0.55 : 1 }}
        >
          {url ? (
            <img
              src={url}
              alt={page === null ? "" : media ? `La pagina ${page} sul foglio ${mediaShort(media)}` : `La pagina ${page}`}
              draggable={false}
              className={css({ position: "absolute", inset: 0, w: "100%", h: "100%", display: "block" })}
            />
          ) : (
            page !== null && (
              <span className={css({ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "muted" })}>
                <Spinner size={20} />
              </span>
            )
          )}
          {!borderless && (
            <span
              aria-hidden="true"
              title="Fin qui arriva la stampante"
              className={css({ position: "absolute", border: "1px dashed", borderColor: "paper.tint", pointerEvents: "none" })}
              style={{ inset: MARGIN_MM * scale }}
            />
          )}
        </div>
        {tooBig && (
          <p role="status" className={oversize}>
            Alla misura vera la pagina è più grande del foglio: se ne stampa il centro.
          </p>
        )}
      </div>

      <div className={css({ display: "flex", alignItems: "center", gap: "8px", h: "52px", px: "16px", flexShrink: 0, fontSize: "14px" })}>
        <button type="button" className={iconButton} aria-label="Pagina precedente" disabled={following || at <= 0} onClick={() => step(-1)}>
          <ChevronLeft size={18} strokeWidth={2} aria-hidden="true" />
        </button>
        {/* Misura fissa: il testo arriva col conteggio delle pagine e cambia durante la stampa, i bottoni ai lati restano fermi */}
        <span
          aria-live={stepped && !following ? "polite" : "off"}
          className={css({ w: "210px", textAlign: "center", color: "muted", fontVariantNumeric: "tabular-nums" })}
        >
          {page === null
            ? "\u00a0"
            : at < 0
              ? `Pagina ${page}: non si stampa`
              : locked
                ? `Pagina ${at + 1} di ${order.length}`
                : `Pagina ${at + 1} di ${order.length} da stampare`}
        </span>
        <button
          type="button"
          className={iconButton}
          aria-label="Pagina successiva"
          disabled={following || at < 0 || at >= order.length - 1}
          onClick={() => step(1)}
        >
          <ChevronRight size={18} strokeWidth={2} aria-hidden="true" />
        </button>
        <span className={css({ flex: 1 })} />
        <button type="button" className={iconButton} aria-label="Rimpicciolisci" disabled={zoom <= ZOOM_MIN} onClick={() => zoomBy(-ZOOM_STEP)}>
          <Minus size={16} strokeWidth={2.5} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={css({ border: 0, bg: "transparent", color: "text", minW: "52px", minH: "touch", fontSize: "14px", fontVariantNumeric: "tabular-nums", borderRadius: "8px", _hover: { bg: "soft" } })}
          title="Tutto il foglio"
          aria-label={`Zoom ${Math.round(zoom * 100)}%: mostra tutto il foglio`}
          onClick={() => setZoom(null)}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button type="button" className={iconButton} aria-label="Ingrandisci" disabled={zoom >= ZOOM_MAX} onClick={() => zoomBy(ZOOM_STEP)}>
          <Plus size={16} strokeWidth={2.5} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}

// Sopra la pagina, appena sopra la riga in fondo: non sposta niente quando compare
const oversize = css({
  position: "absolute",
  bottom: "64px",
  left: "50%",
  transform: "translateX(-50%)",
  maxW: "calc(100% - 32px)",
  m: 0,
  px: "14px",
  py: "8px",
  borderRadius: "10px",
  bg: "card",
  boxShadow: "paper",
  fontSize: "13px",
  color: "text",
  textAlign: "center",
});

const toolbar = css({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  minH: "60px",
  px: "16px",
  flexShrink: 0,
  bg: "card",
  borderBottom: "1px solid {colors.divider}",
});

const iconButton = css({
  w: "touch",
  h: "touch",
  flexShrink: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  border: 0,
  borderRadius: "10px",
  bg: "transparent",
  color: "primary",
  _hover: { _enabled: { bg: "soft" } },
  _disabled: { opacity: 0.4 },
  _focusVisible: { outline: "2px solid", outlineColor: "primary" },
});

const toolButton = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  minH: "touch",
  px: "10px",
  border: 0,
  borderRadius: "10px",
  bg: "transparent",
  color: "primary",
  fontSize: "14px",
  fontWeight: "medium",
  _hover: { _enabled: { bg: "soft" } },
  _disabled: { opacity: 0.45, cursor: "not-allowed" },
});
