import { CircleAlert, Info } from "lucide-react";
import { css } from "../../styled-system/css";

/** La riga sotto il titolo: dove stanno le scansioni o, se qualcosa non è
 *  andato, l'errore al suo posto. Alta una riga sempre, così niente si sposta. */
export function MessageLine({ error }: { error: string | null }) {
  const Icon = error ? CircleAlert : Info;
  const text = error ?? "Le scansioni restano solo su questo Mac, nella cartella di PrintDesk.";
  return (
    <p
      role="status"
      data-selectable
      title={error ?? undefined}
      className={css({
        m: 0,
        h: "20px",
        display: "flex",
        alignItems: "center",
        gap: "8px",
        fontSize: "13px",
        color: error ? "error" : "muted",
        minW: 0,
      })}
    >
      <Icon size={14} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0 })} />
      <span className={css({ truncate: true })}>{text}</span>
    </p>
  );
}
