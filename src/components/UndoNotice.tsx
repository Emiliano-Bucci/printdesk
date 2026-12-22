// L'avviso in basso con Annulla, per 6 secondi (TRASH_DELAY_MS): il documento
// spostato nel Cestino e le pagine eliminate durante una scansione.
import { Trash } from "lucide-react";
import { css } from "../../styled-system/css";
import { noRepeat, onceAGesture } from "../lib/gesture";
import { Popover } from "./Reveal";

/** Si scrive sempre: con `text` null non c'è, e sparisce con il suo movimento */
export function UndoNotice({ text, onUndo }: { text: string | null; onUndo: () => void }) {
  return (
    <Popover open={text !== null} from="below" centered role="status" className={toast}>
      <Trash size={16} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0, color: "onPrimary.muted" })} />
      <span>{text}</span>
      <button type="button" className={toastButton} onClick={onceAGesture(onUndo)} onKeyDown={noRepeat}>
        Annulla
      </button>
    </Popover>
  );
}

/** In basso al centro della finestra */
const toast = css({
  position: "fixed",
  left: "50%",
  bottom: "26px",
  transform: "translateX(-50%)",
  zIndex: 5,
  display: "flex",
  alignItems: "center",
  gap: "16px",
  p: "10px 10px 10px 16px",
  borderRadius: "10px",
  bg: "ctl.primaryActive",
  color: "onPrimary",
  fontSize: "14px",
  whiteSpace: "nowrap",
  boxShadow: "0 20px 40px -16px rgba(34,38,31,.6)",
});
const toastButton = css({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  h: "30px",
  px: "16px",
  border: 0,
  borderRadius: "button",
  bg: "onPrimary.tint",
  color: "onPrimary",
  fontSize: "14px",
  fontWeight: "semibold",
  lineHeight: 1.4,
  whiteSpace: "nowrap",
  transition: "background {durations.ctl} {easings.ctl}, box-shadow {durations.ctl} {easings.ctl}",
  "&:hover": { bg: "onPrimary.badge" },
});
