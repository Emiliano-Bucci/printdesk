// L'anteprima dell'editor (tavola cp/editor.html): la pagina sul foglio
// scelto, disegnata come uscirà, con il margine che la stampante non
// raggiunge. Sopra, al centro: Ritaglia, le due rotazioni e come sta la pagina
// sul foglio (Adatta · Reale · Riempi); sotto: quale foglio si vede, con le
// pagine escluse, e lo zoom; durante la stampa, dov'è arrivata. Le
// pagine si sfogliano dalla colonna a sinistra.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Crop, Minus, Plus, RotateCcw, RotateCw, Trash } from "lucide-react";
import { css } from "../../../styled-system/css";
import { token } from "../../../styled-system/tokens";
import { Segmented } from "../../components/Segmented";
import { noRepeat, onceAGesture } from "../../lib/gesture";
import { Popover } from "../../components/Reveal";
import { FITS, placement, type Fit, type PageDocument, type PageSize } from "../../lib/pages";
import { mediaShort, type MediaChoice } from "../../lib/printOptions";
import { usePageImage } from "../../lib/usePageImage";
import { buttonSecondaryRaw, Spinner } from "../../ui";

const FIT_LABELS: Record<Fit, string> = { fit: "Adatta", actual: "Reale", fill: "Riempi" };

/** Il margine che una stampante con i bordi non raggiunge, in millimetri (quello comune) */
const MARGIN_MM = 3;
const CSS_PX_PER_MM = 96 / 25.4;
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 2;
const ZOOM_STEP = 0.1;

interface Props {
  doc: PageDocument | null;
  /** Le pagine da stampare, in ordine: il contatore conta quelle */
  order: readonly number[];
  /** La pagina che si vede */
  page: number | null;
  /** Le pagine tolte dalla colonna, nel suo ordine: il contatore lo dice */
  excluded: readonly number[];
  media: MediaChoice | null;
  borderless: boolean;
  /** Come sta la pagina, già con il senza bordi (effectiveFit) */
  fit: Fit;
  onFit: (fit: Fit) => void;
  turns: Readonly<Record<number, number>>;
  onRotate: (page: number, by: 1 | -1) => void;
  /** Durante la stampa e sul suo risultato: si guarda, non si cambia */
  locked: boolean;
  /** Durante e dopo la stampa, al posto della riga sotto: "Sta stampando il foglio 2" */
  runText?: string;
  /** La stampa va avanti o è in pausa: la barra in alto è sbiadita. Finita, torna piena (spenta) */
  running?: boolean;
  /** Apre il ritaglio della pagina */
  onCrop?: (page: number) => void;
  /**
   * In modalità scansione (cp/scansione-piupagine.html): nella barra «Elimina
   * pagina» al posto di Adatta · Reale · Riempi, sotto «Pagina 3 di 3»
   */
  scan?: { onDelete: (page: number) => void; saving: boolean };
}

/** Alla misura vera la pagina esce dal foglio (mezzo millimetro di tolleranza) */
function overflows(size: PageSize, media: MediaChoice, turns: number | undefined): boolean {
  const { rect } = placement(size.widthHmm, size.heightHmm, media.widthHmm, media.heightHmm, { fit: "actual", turns }, 1);
  return rect.width > media.widthHmm + 50 || rect.height > media.heightHmm + 50;
}

export function Preview({ doc, order, page, excluded, media, borderless, fit, onFit, turns, onRotate, locked, runText, running = false, onCrop, scan }: Props) {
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
  // Durante e dopo la stampa i pulsanti dello zoom non ci sono: si vede il foglio
  // intero. Tornati alle opzioni vale di nuovo lo zoom scelto
  const zoom = runText === undefined ? (chosenZoom ?? fitZoom) : fitZoom;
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
  // In scansione la pagina si chiama con il suo posto, come nella colonna
  const pageNumber = scan ? at + 1 : page;
  const zoomBy = (by: number) => setZoom(Math.round(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom + by)) * 100) / 100);

  return (
    <section aria-label="Anteprima" className={stageColumn}>
      <div
        role="toolbar"
        aria-label="Pagina sul foglio"
        className={toolbar}
        // Durante la stampa si vede che la barra è ferma (tavole cp/editor-incorso.html e cp/editor-finita.html)
        style={{ opacity: running ? 0.45 : 1 }}
      >
        <button
          type="button"
          className={toolButton}
          disabled={locked || page === null || !doc || !onCrop}
          onClick={() => page !== null && onCrop?.(page)}
        >
          <Crop size={16} strokeWidth={2} aria-hidden="true" />
          Ritaglia
        </button>
        <button
          type="button"
          className={toolButton}
          aria-label="Ruota a sinistra"
          disabled={locked || page === null}
          onClick={() => page !== null && onRotate(page, -1)}
        >
          <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={toolButton}
          aria-label="Ruota a destra"
          disabled={locked || page === null}
          onClick={() => page !== null && onRotate(page, 1)}
        >
          <RotateCw size={16} strokeWidth={2} aria-hidden="true" />
        </button>
        {scan && (
          <button
            type="button"
            className={deleteButton}
            disabled={scan.saving || page === null}
            onClick={onceAGesture(() => page !== null && scan.onDelete(page))}
            onKeyDown={noRepeat}
          >
            <Trash size={16} strokeWidth={2} aria-hidden="true" />
            Elimina pagina
          </button>
        )}
        <span aria-hidden="true" hidden={!!scan} className={divider} />
        <div hidden={!!scan}>
          <Segmented<Fit>
            label="Come sta la pagina sul foglio"
            hideLabel
            inline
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

      <div ref={stage} className={css({ flex: 1, minH: 0, alignSelf: "stretch", overflow: "auto", display: "flex", p: "32px" })}>
        <div
          className={css({ position: "relative", m: "auto", flexShrink: 0, bg: "paper", boxShadow: "paper", overflow: "hidden" })}
          // Durante la stampa la pagina passa in secondo piano: conta il pannello
          style={{ width: sheetW * scale, height: sheetH * scale, opacity: locked ? 0.55 : 1 }}
        >
          {url ? (
            <img
              src={url}
              alt={page === null ? "" : media ? `La pagina ${pageNumber} sul foglio ${mediaShort(media)}` : `La pagina ${pageNumber}`}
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
              // Fuori dal tratteggio un velo bianco: lì la stampante non arriva. Un pixel in più,
              // tagliato dal foglio, perché gli arrotondamenti non lascino scoperto il bordo
              style={{ inset: MARGIN_MM * scale, boxShadow: `0 0 0 ${MARGIN_MM * scale + 1}px ${token.var("colors.paper.veil")}` }}
            />
          )}
        </div>
        <Popover open={tooBig} from="still" centered role="status" className={oversize}>
          Alla misura vera la pagina è più grande del foglio: se ne stampa il centro.
        </Popover>
      </div>

      {runText !== undefined ? (
        // Durante la stampa la riga dice dov'è arrivata, senza lo zoom (tavola cp/editor-incorso.html)
        <div className={footer}>
          <span>{runText}</span>
        </div>
      ) : (
        <div className={footer}>
          <span>
            {page === null
              ? "\u00a0"
              : at < 0
                ? `La pagina ${page} non si stampa`
                : `${scan ? "Pagina" : "Foglio"} ${at + 1} di ${order.length}${scan ? "" : excludedText(excluded)}`}
          </span>
          <span className={css({ display: "flex", alignItems: "center", gap: "8px" })}>
            <button type="button" className={zoomButton} aria-label="Rimpicciolisci" disabled={zoom <= ZOOM_MIN} onClick={() => zoomBy(-ZOOM_STEP)}>
              <Minus size={16} strokeWidth={2} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={zoomValue}
              title="Tutto il foglio"
              aria-label={`Zoom ${Math.round(zoom * 100)}%: mostra tutto il foglio`}
              onClick={() => setZoom(null)}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button type="button" className={zoomButton} aria-label="Ingrandisci" disabled={zoom >= ZOOM_MAX} onClick={() => zoomBy(ZOOM_STEP)}>
              <Plus size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </span>
        </div>
      )}
    </section>
  );
}

/** ", la pagina 3 è esclusa", ", le pagine 2 e 4 sono escluse", ", 5 pagine escluse" */
function excludedText(pages: readonly number[]): string {
  if (!pages.length) return "";
  if (pages.length === 1) return `, la pagina ${pages[0]} è esclusa`;
  if (pages.length > 3) return `, ${pages.length} pagine escluse`;
  return `, le pagine ${pages.slice(0, -1).join(", ")} e ${pages[pages.length - 1]} sono escluse`;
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

// La colonna dell'anteprima, sul tavolo: la barra in alto al centro, il foglio, la riga in fondo
const stageColumn = css({
  position: "relative",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "12px",
  minW: 0,
  minH: 0,
  pt: "14px",
  px: "20px",
  pb: "12px",
  bg: "zone",
  lineHeight: 1.4,
});

const toolbar = css({ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 });

// Il pulsante di testo della tavola (`.btn.g`) col colore del testo: Ritaglia e le rotazioni
const toolButtonRaw = css.raw({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  flexShrink: 0,
  h: "38px",
  px: "8px",
  border: 0,
  borderRadius: "button",
  bg: "transparent",
  color: "text",
  fontSize: "14px",
  fontWeight: "semibold",
  whiteSpace: "nowrap",
  transition: "color {durations.ctl} {easings.ctl}, background {durations.ctl} {easings.ctl}",
  // Un pulsante testuale: cambia solo il colore, senza sfondo
  "&:hover:enabled": { color: "ctl.ghostHover" },
  "&:active:enabled, &:active:hover:enabled": { color: "ctl.ghostActive" },
  _disabled: { bg: "transparent", color: "ctl.offText", cursor: "not-allowed" },
});

const toolButton = css(toolButtonRaw);
const deleteButton = css(toolButtonRaw, {
  color: "error",
  "&:hover:enabled": { bg: "ctl.dangerHover", color: "error" },
  "&:active:enabled, &:active:hover:enabled": { bg: "ctl.dangerActive", color: "error" },
});
const divider = css({ flexShrink: 0, w: "1px", h: "20px", mx: "4px", bg: "divider", "&[hidden]": { display: "none" } });

const footer = css({
  alignSelf: "stretch",
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  flexShrink: 0,
  // Alta come i pulsanti dello zoom anche senza: quando parte la stampa il foglio non cresce
  minH: "28px",
  fontSize: "13px",
  color: "muted",
  fontVariantNumeric: "tabular-nums",
});

// Il pulsante secondario piccolo della tavola (`.btn.s`, 28 × 28)
const zoomButton = css(buttonSecondaryRaw, { w: "28px", h: "28px", minH: "28px", px: 0 });

const zoomValue = css({
  border: 0,
  p: 0,
  bg: "transparent",
  color: "muted",
  fontSize: "13px",
  fontVariantNumeric: "tabular-nums",
  borderRadius: "6px",
  transition: "color {durations.ctl} {easings.ctl}",
  "&:hover:enabled": { color: "ctl.ghostHover" },
  "&:active:enabled, &:active:hover:enabled": { color: "ctl.ghostActive" },
});
