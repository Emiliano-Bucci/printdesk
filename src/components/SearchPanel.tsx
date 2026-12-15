// Il pannello blu della ricerca: nome, parola e dettaglio, finché una stampante
// non è scelta. Dopo c'è la barra laterale con il blocco di stato.
import { css } from "../../styled-system/css";
import { titleRaw } from "../ui";
import { Rings } from "./Rings";

export function SearchPanel({ caption, word, detail }: { caption: string; word: string; detail: string }) {
  return (
    <section
      aria-label="Stato della stampante"
      className={css({
        position: "relative",
        overflow: "hidden",
        backgroundImage: "token(gradients.printerZone)",
        color: "onPrussian",
        display: "flex",
        flexDirection: "column",
        minH: 0,
        // In alto lo spazio per i pulsanti rosso/giallo/verde della finestra
        p: "142px 44px 34px",
      })}
    >
      <Rings />
      <div className={css({ position: "relative" })}>
        <span data-selectable className={css({ fontSize: "13px", color: "onPrussian.muted", letterSpacing: ".02em" })}>
          {caption}
        </span>
        <h1 aria-live="polite" className={css(titleRaw, { m: 0, mt: "6px", letterSpacing: "display", fontSize: "84px", lineHeight: 1 })}>
          {word}
        </h1>
        <p className={css({ m: 0, mt: "16px", fontSize: "16px", color: "onPrussian.soft", lineHeight: 1.5, maxW: "380px" })}>{detail}</p>
      </div>
    </section>
  );
}
