// La seconda barra del foglio da comporre (tavola componi/elemento.html), sotto quella del titolo: a sinistra Chiudi,
// Aggiungi, Annulla e Ripeti, a destra il nome con quello che contiene ed Elimina. Quello che riguarda un elemento o
// un foglio sta nei suoi tre puntini.
import { Redo2, Trash, Undo2, X } from "lucide-react";
import type { RefObject } from "react";
import { css } from "../../../styled-system/css";
import { titleRaw } from "../../ui";
import { dividerRaw, toolButtonRaw } from "../editor/Preview";
import { AddMenu, type AddFrom } from "./AddMenu";

export function SheetBar({
  name,
  detail,
  onClose,
  from,
  opening,
  addRef,
  undo,
  redo,
  cropping,
  printing,
  onTrash,
  trashOff,
}: {
  name: string;
  /** "1 foglio, A4, salvato", o a che punto è la stampa */
  detail: string;
  /** Il pulsante premuto: chi chiede conferma ci riporta il fuoco */
  onClose: (button: HTMLElement) => void;
  from: AddFrom;
  opening: boolean;
  addRef: RefObject<HTMLButtonElement | null>;
  undo: (() => void) | null;
  redo: (() => void) | null;
  cropping: boolean;
  /** Durante e dopo la stampa il foglio si guarda e basta */
  printing: boolean;
  onTrash: (button: HTMLElement) => void;
  /** Perché non si può eliminare */
  trashOff?: string;
}) {
  return (
    <div role="toolbar" aria-label="Il foglio" className={bar}>
      <button type="button" className={tool} onClick={(e) => onClose(e.currentTarget)}>
        <X size={16} strokeWidth={2} aria-hidden="true" />
        Chiudi
      </button>
      {!printing && (
        <>
          <span aria-hidden="true" className={separator} />
          <AddMenu from={from} opening={opening} disabled={cropping} button={addRef} />
          <button type="button" className={tool} disabled={!undo} onClick={() => undo?.()}>
            <Undo2 size={16} strokeWidth={2} aria-hidden="true" />
            Annulla
          </button>
          <button type="button" className={tool} disabled={!redo} onClick={() => redo?.()}>
            <Redo2 size={16} strokeWidth={2} aria-hidden="true" />
            Ripeti
          </button>
        </>
      )}
      <div className={about}>
        <h2 data-selectable title={name} className={heading}>
          {/* Isolato: un nome da destra a sinistra non rovescia il resto della riga */}
          <bdi>{name}</bdi>
        </h2>
        <div className={small}>{detail}</div>
      </div>
      <span aria-hidden="true" className={separator} />
      <button type="button" className={dangerTool} disabled={!!trashOff} title={trashOff} onClick={(e) => onTrash(e.currentTarget)}>
        <Trash size={18} strokeWidth={2} aria-hidden="true" />
        Elimina
      </button>
    </div>
  );
}

const bar = css({
  gridColumn: "1 / -1",
  position: "relative",
  zIndex: 6,
  display: "flex",
  alignItems: "center",
  gap: "4px",
  minW: 0,
  h: "titleBar",
  px: "12px",
  bg: "card",
  borderBottom: "1px solid {colors.divider}",
});
const separator = css(dividerRaw, { h: "24px", mx: "8px" });
const toolRaw = css.raw(toolButtonRaw, { h: "34px", px: "9px", fontWeight: "semibold", _disabled: { color: "text", opacity: 0.4 } });
const tool = css(toolRaw);
const dangerTool = css(toolRaw, {
  color: "error",
  _disabled: { color: "error", opacity: 0.4 },
  "&:hover:enabled": { bg: "ctl.dangerHover", color: "error" },
  "&:active:enabled": { bg: "ctl.dangerActive", color: "error" },
});
// Il nome lungo si accorcia: i comandi restano interi
const about = css({ flex: 1, minW: 0, px: "4px", textAlign: "right", lineHeight: 1.25 });
const cut = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;
const heading = css(titleRaw, cut, { m: 0, fontWeight: "700", fontSize: "14px", lineHeight: 1.25, letterSpacing: "normal", outline: "none" });
const small = css(cut, { fontSize: "12px", lineHeight: "18px", pt: "1px", color: "muted", fontVariantNumeric: "tabular-nums" });
