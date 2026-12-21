// L'intestazione dell'editor (design/proposte-ux/b2-editor-stampa.html): il
// nome del documento, cosa contiene e Chiudi. Durante la stampa Chiudi resta:
// riporta alla Scrivania, e la stampa va avanti. Si salva dalla scheda Salva
// del pannello, non da qui.
import { FileText, Image as ImageIcon, X } from "lucide-react";
import { css } from "../../../styled-system/css";
import { isPdfName } from "../../lib/pages";
import { titleRaw } from "../../ui";

export function DocHead({
  name,
  pdf,
  detail,
  printing,
  onClose,
}: {
  name: string;
  pdf: boolean;
  /** "3 pagine · A4 · dal Mac", o lo stato della stampa */
  detail: string;
  printing: boolean;
  onClose: () => void;
}) {
  const Icon = pdf ? FileText : ImageIcon;
  return (
    <header
      // Sopra la barra del titolo (App.tsx), che copre i primi 38px: da qui si trascina la finestra
      data-tauri-drag-region
      className={css({
        position: "relative",
        zIndex: 11,
        gridColumn: "1 / -1",
        display: "flex",
        alignItems: "center",
        gap: "14px",
        minW: 0,
        h: "60px",
        px: "24px",
        bg: "card",
        borderBottom: "1px solid {colors.divider}",
      })}
    >
      <Icon size={22} strokeWidth={1.8} aria-hidden="true" className={css({ flexShrink: 0, color: "muted" })} />
      <div className={css({ minW: 0, flex: 1, display: "flex", flexDirection: "column", gap: "1px" })}>
        <h2 data-selectable title={name} className={heading}>
          {/* Isolato: un nome da destra a sinistra non rovescia il resto della riga */}
          <bdi>{name}</bdi>
        </h2>
        <span className={css({ fontSize: "13px", color: "muted", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" })}>
          {detail}
        </span>
      </div>
      {printing && (
        <span className={css({ fontSize: "13px", color: "muted", flexShrink: 0 })}>La stampa continua anche se torni alla Scrivania</span>
      )}
      <button type="button" className={headButton} onClick={onClose}>
        <X size={18} strokeWidth={2} aria-hidden="true" />
        Chiudi
      </button>
    </header>
  );
}

const heading = css(titleRaw, {
  m: 0,
  fontSize: "17px",
  lineHeight: 1.2,
  letterSpacing: "normal",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  outline: "none",
});

const headButton = css({
  // Sopra la striscia per trascinare la finestra (App.tsx), che copre i primi 38px
  position: "relative",
  zIndex: 11,
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  flexShrink: 0,
  minH: "touch",
  px: "10px",
  border: 0,
  borderRadius: "10px",
  bg: "transparent",
  color: "primary",
  fontSize: "15px",
  fontWeight: "semibold",
  _hover: { bg: "zone" },
  _disabled: { color: "muted", cursor: "default", _hover: { bg: "transparent" } },
  _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "1px" },
});

/** "relazione.pdf" → è un PDF? Per l'icona, dal primo file (come FileLine) */
export const firstIsPdf = (files: readonly File[]) => !files[0] || isPdfName(files[0].name);
