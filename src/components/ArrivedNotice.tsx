// L'avviso di un documento arrivato dal Mac («Apri con») mentre quello aperto non si può lasciare: sopra il pannello
// dell'editor e del foglio da comporre.
import { css } from "../../styled-system/css";
import { textLink } from "../ui";

/** role status e non aria-live: l'ultimo [aria-live] del pannello è il riepilogo dei fogli */
export function ArrivedNotice({ text, action, disabled, onAction }: { text: string; action: string; disabled?: boolean; onAction: (button: HTMLElement) => void }) {
  return (
    <div className={css({ display: "flex", flexDirection: "column", gap: "10px", m: "16px", mb: 0, p: "12px 14px", bg: "zone", borderRadius: "12px" })}>
      <p role="status" className={css({ m: 0, fontSize: "13px", lineHeight: 1.4, color: "text" })}>
        {text}
      </p>
      <button type="button" className={css(textLink.raw(), { alignSelf: "flex-start" })} disabled={disabled} onClick={(e) => onAction(e.currentTarget)}>
        {action}
      </button>
    </div>
  );
}
