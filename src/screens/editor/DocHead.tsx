// L'intestazione dell'editor (design/proposte-ux/b2-editor-stampa.html): il
// nome del documento, cosa contiene e Chiudi. Durante la stampa Chiudi resta:
// riporta alla Scrivania, e la stampa va avanti. Con una pagina ritagliata
// c'è anche "Salva in Documenti", con com'è andato il salvataggio.
import { FileText, FolderDown, Image as ImageIcon, X } from "lucide-react";
import { css } from "../../../styled-system/css";
import { isPdfName } from "../../lib/pages";
import { titleRaw } from "../../ui";

export function DocHead({
  name,
  pdf,
  detail,
  printing,
  save,
  onClose,
}: {
  name: string;
  pdf: boolean;
  /** "3 pagine · A4 · dal Mac", o lo stato della stampa */
  detail: string;
  printing: boolean;
  /** "Salva in Documenti": solo con una pagina ritagliata */
  save?: DocSave;
  onClose: () => void;
}) {
  const Icon = pdf ? FileText : ImageIcon;
  return (
    <header
      className={css({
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
      {save && <SaveButton {...save} />}
      <button type="button" className={headButton} onClick={onClose}>
        <X size={18} strokeWidth={2} aria-hidden="true" />
        Chiudi
      </button>
    </header>
  );
}

/** Il salvataggio in Documenti di un documento ritagliato */
export interface DocSave {
  /** Si sta salvando: il pulsante non riparte */
  saving: boolean;
  /** Com'è andato l'ultimo salvataggio, finché il documento è quello */
  result: { text: string; error: boolean } | null;
  /** Non ora (una stampa in corso) */
  disabled: boolean;
  onSave: () => void;
}

function SaveButton({ saving, result, disabled, onSave }: DocSave) {
  return (
    <>
      {saving ? (
        <span role="status" className={saveNote}>
          Salvo in Documenti…
        </span>
      ) : (
        result && (
          <span role={result.error ? "alert" : "status"} title={result.text} className={css(saveNoteRaw, result.error && { color: "error" })}>
            {result.text}
          </span>
        )
      )}
      <button type="button" className={headButton} onClick={onSave} disabled={disabled || saving} aria-busy={saving}>
        <FolderDown size={18} strokeWidth={2} aria-hidden="true" />
        Salva in Documenti
      </button>
    </>
  );
}

const saveNoteRaw = css.raw({
  flex: "0 1 auto",
  minW: 0,
  maxW: "45%",
  fontSize: "13px",
  lineHeight: 1.35,
  color: "muted",
  lineClamp: 2,
});
const saveNote = css(saveNoteRaw);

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
