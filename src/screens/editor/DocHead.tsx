// La barra del titolo dell'editor, a finestra intera (tavola cp/editor.html,
// `.bar`): a sinistra, dopo i pulsanti della finestra, Chiudi, il nome del
// documento e cosa contiene; al centro la pillola dello stato (Shell). Durante
// la stampa Chiudi resta: riporta alla Scrivania, e la stampa va avanti. Si
// salva dalla scheda Salva del pannello, non da qui.
import { X } from "lucide-react";
import { css } from "../../../styled-system/css";
import { titleRaw } from "../../ui";

export function DocHead({
  name,
  detail,
  printing,
  onClose,
  closeLabel = "Chiudi",
}: {
  name: string;
  /** "3 pagine, A4, dal Mac", "3 pagine, PDF, da Documenti", o lo stato della stampa */
  detail: string;
  printing: boolean;
  /** Il pulsante premuto: chi chiede conferma ci riporta il fuoco */
  onClose: (button: HTMLElement) => void;
  /** «Annulla» durante il ritaglio (tavola cp/ritaglio.html): torna all'editor, non alla Scrivania */
  closeLabel?: string;
}) {
  return (
    <header
      // La barra del titolo della finestra: da qui si trascina
      data-titlebar
      data-tauri-drag-region
      className={bar}
    >
      <div className={left}>
        <button type="button" className={closeButton} onClick={(e) => onClose(e.currentTarget)}>
          <X size={16} strokeWidth={2} aria-hidden="true" />
          {closeLabel}
        </button>
        <span aria-hidden="true" className={css({ flexShrink: 0, w: "1px", h: "20px", bg: "divider" })} />
        {/* Come la tavola: il dettaglio piccolo sta in una riga del testo di base (15 px, 1,4) */}
        <div className={css({ minW: 0, fontSize: "15px", lineHeight: 1.4 })}>
          <h2 data-selectable title={name} className={heading}>
            {/* Isolato: un nome da destra a sinistra non rovescia il resto della riga */}
            <bdi>{name}</bdi>
          </h2>
          <div className={css({ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "muted" })}>
            <span className={css({ fontSize: "12px", fontVariantNumeric: "tabular-nums" })}>{detail}</span>
          </div>
        </div>
      </div>
      {/* Su due righe: fra la pillola e la versione c'è poco posto */}
      {printing && (
        <span className={css({ ml: "auto", w: "150px", textAlign: "right", fontSize: "12px", lineHeight: 1.3, color: "muted", flexShrink: 0 })}>La stampa continua anche se torni alla Scrivania</span>
      )}
    </header>
  );
}

/** Metà del pulsante della pillola (StatusPill, 360 px) più lo spazio prima di lei */
const PILL_HALF = "192px";
/** I pulsanti rosso/giallo/verde della finestra, prima di Chiudi */
const LIGHTS = "var(--lights-left)";

const bar = css({
  position: "relative",
  zIndex: 11,
  gridColumn: "1 / -1",
  display: "flex",
  alignItems: "center",
  gap: "10px",
  minW: 0,
  h: "titleBar",
  // A destra c'è la versione (Version)
  pr: "108px",
  bg: "titleBar",
  borderBottom: "1px solid {colors.divider}",
  pl: LIGHTS,
});

const left = css({
  display: "flex",
  alignItems: "center",
  gap: "10px",
  minW: 0,
  // Tutto prima della pillola, che sta al centro della finestra: un nome lungo si accorcia
  maxW: `calc(50vw - ${LIGHTS} - ${PILL_HALF})`,
});

const heading = css(titleRaw, {
  m: 0,
  // Il grassetto pieno della tavola (`<b>` della `.bar`), più del semibold dei titoli
  fontWeight: "700",
  fontSize: "14px",
  lineHeight: 1.2,
  letterSpacing: "normal",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  outline: "none",
});

const closeButton = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "8px",
  flexShrink: 0,
  h: "30px",
  px: "8px",
  border: 0,
  borderRadius: "button",
  bg: "transparent",
  color: "text",
  fontSize: "14px",
  fontWeight: "semibold",
  transition: "color {durations.ctl} {easings.ctl}",
  "&:hover:enabled": { color: "ctl.ghostHover" },
  "&:active:enabled, &:active:hover:enabled": { color: "ctl.ghostActive" },
  _disabled: { color: "muted", cursor: "default" },
});
