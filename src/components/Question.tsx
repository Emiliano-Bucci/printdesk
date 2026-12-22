// La domanda prima di perdere qualcosa (tavole cp/documenti-elimina.html e
// cp/scansione-chiudi.html): cosa si perde, Annulla e il pulsante rosso che lo
// dice. Esc o Annulla la chiudono senza cambiare niente.
import { useEffect, useId, useRef } from "react";
import { css, cx } from "../../styled-system/css";
import { boardButtonRaw, boardGhostRaw } from "../ui";
import { Popover } from "./Reveal";

export function Question({
  open,
  title,
  text,
  confirm,
  onCancel,
  onConfirm,
  from = "below",
  className,
}: {
  open: boolean;
  title: string;
  text: string;
  /** Il pulsante rosso: dice cosa succede */
  confirm: string;
  onCancel: () => void;
  onConfirm: () => void;
  from?: "above" | "below";
  /** Dove sta, dentro la pagina che la apre */
  className: string;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) box.current?.focus({ preventScroll: true });
  }, [open]);
  return (
    <Popover
      open={open}
      from={from}
      ref={box}
      role="alertdialog"
      aria-labelledby={`${id}-titolo`}
      aria-describedby={`${id}-testo`}
      tabIndex={-1}
      className={cx(questionBox, className)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
    >
      <b id={`${id}-titolo`} className={css({ display: "block", fontWeight: 700 })}>
        {title}
      </b>
      <span id={`${id}-testo`} className={css({ fontSize: "13px", color: "muted" })}>
        {text}
      </span>
      <div className={css({ display: "flex", justifyContent: "flex-end", gap: "8px", mt: "14px" })}>
        <button type="button" className={buttonGhost} onClick={onCancel}>
          Annulla
        </button>
        <button type="button" className={buttonDanger} onClick={onConfirm}>
          {confirm}
        </button>
      </div>
    </Popover>
  );
}

const buttonGhost = css(boardGhostRaw);
const buttonDanger = css(boardButtonRaw, {
  bg: "ctl.surface",
  color: "error",
  boxShadow: "inset 0 0 0 1px {colors.ctl.dangerLine}",
  "&:hover:enabled": { bg: "ctl.dangerHover" },
  "&:active:enabled": { bg: "ctl.dangerActive", boxShadow: "inset 0 0 0 1px {colors.ctl.dangerLineActive}" },
});

const questionBox = css({
  position: "absolute",
  w: "290px",
  bg: "popover.bg",
  borderRadius: "14px",
  boxShadow: "popover",
  p: "18px",
  // La riga della tavola, qualunque sia quella della pagina che la apre
  fontSize: "15px",
  lineHeight: 1.4,
  textAlign: "left",
  outline: "none",
  _focusVisible: { outline: "none" },
});
