// Quanto è grande il foglio a video, con i pulsanti per cambiarlo: l'anteprima dell'editor e il foglio da comporre.
import { useLayoutEffect, useState, type RefObject } from "react";
import { Minus, Plus } from "lucide-react";
import { css } from "../../../styled-system/css";
import type { Size } from "../../lib/crop";
import { buttonSecondaryRaw } from "../../ui";

const CSS_PX_PER_MM = 96 / 25.4;
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 2;
const ZOOM_STEP = 0.1;

export interface ZoomView {
  zoom: number;
  /** Pixel della finestra per millimetro del foglio */
  scale: number;
  /** Il foglio ci sta tutto, senza scorrere */
  fitted: boolean;
  zoomBy: (by: number) => void;
  /** Tutto il foglio nello spazio che c'è */
  showAll: () => void;
}

/**
 * Lo zoom del foglio `sheet` (in millimetri) dentro `stage`: tutto il foglio
 * finché non se ne sceglie un altro, o sempre con `whole`. `room`: i pixel da
 * lasciare liberi intorno, in tutto.
 */
export function useZoom(
  stage: RefObject<HTMLElement | null>,
  sheet: Size,
  { whole = false, room = { width: 64, height: 64 } }: { whole?: boolean; room?: Size } = {},
): ZoomView {
  const [area, setArea] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => setArea({ width: el.clientWidth, height: el.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [stage]);
  // null: il foglio intero nello spazio che c'è
  const [chosen, setZoom] = useState<number | null>(null);
  const fit = area
    ? Math.max(
        ZOOM_MIN,
        Math.min(1, (area.width - room.width) / (sheet.width * CSS_PX_PER_MM), (area.height - room.height) / (sheet.height * CSS_PX_PER_MM)),
      )
    : 0.5;
  // Alla misura minima il foglio può uscire dallo spazio che c'è
  const fits = !!area && sheet.width * fit * CSS_PX_PER_MM <= area.width && sheet.height * fit * CSS_PX_PER_MM <= area.height;
  const zoom = whole ? fit : (chosen ?? fit);
  return {
    zoom,
    scale: zoom * CSS_PX_PER_MM,
    fitted: fits && zoom <= fit,
    zoomBy: (by) => setZoom(Math.round(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom + by)) * 100) / 100),
    showAll: () => setZoom(null),
  };
}

export function ZoomButtons({ view }: { view: ZoomView }) {
  return (
    <span className={css({ display: "flex", alignItems: "center", gap: "8px" })}>
      <button type="button" className={zoomButton} aria-label="Rimpicciolisci" disabled={view.zoom <= ZOOM_MIN} onClick={() => view.zoomBy(-ZOOM_STEP)}>
        <Minus size={16} strokeWidth={2} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={zoomValue}
        title="Tutto il foglio"
        aria-label={`Zoom ${Math.round(view.zoom * 100)}%: mostra tutto il foglio`}
        onClick={() => view.showAll()}
      >
        {Math.round(view.zoom * 100)}%
      </button>
      <button type="button" className={zoomButton} aria-label="Ingrandisci" disabled={view.zoom >= ZOOM_MAX} onClick={() => view.zoomBy(ZOOM_STEP)}>
        <Plus size={16} strokeWidth={2} aria-hidden="true" />
      </button>
    </span>
  );
}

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
