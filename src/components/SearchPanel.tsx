// Il pannello verde pino della Ricerca (tavole cp/ricerca e cp/ricerca-nessuna): il
// nome, il saluto, due righe su cosa succede e due fogli disegnati in basso.
// Finché una stampante non è scelta; dopo c'è la barra laterale.
import { css } from "../../styled-system/css";

export function SearchPanel({ caption, word, detail }: { caption: string; word: string; detail: string }) {
  return (
    <div
      className={css({
        position: "relative",
        w: "420px",
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        minH: 0,
        bg: "welcome.bg",
        color: "welcome.text",
        // In alto lo spazio per i pulsanti rosso/giallo/verde della finestra
        p: "120px 48px 48px",
      })}
    >
      <span data-selectable className={css({ fontSize: "14px", fontWeight: "semibold", color: "welcome.caption" })}>
        {caption}
      </span>
      <div
        className={css({
          mt: "14px",
          fontSize: "64px",
          fontWeight: "bold",
          letterSpacing: "title",
          lineHeight: 1,
          fontVariationSettings: "'opsz' 96",
        })}
      >
        {word}
      </div>
      <p className={css({ m: 0, mt: "18px", fontSize: "17px", lineHeight: 1.4, color: "welcome.detail", maxW: "28ch" })}>
        {detail}
      </p>
      <div aria-hidden="true" className={css({ position: "relative", mt: "auto", h: "160px" })}>
        <Sheet left="0" bottom="0" turn="-5deg" />
        <Sheet left="70px" bottom="10px" turn="4deg" />
      </div>
    </div>
  );
}

const sheet = css({
  position: "absolute",
  w: "110px",
  h: "146px",
  p: "14px",
  bg: "paper",
  borderRadius: "sheet",
  boxShadow: "welcomeSheet",
  display: "flex",
  flexDirection: "column",
  gap: "8px",
});
const line = css({ display: "block", h: "4px", bg: "welcome.sheetLine", borderRadius: "1px" });
const heading = css({ display: "block", h: "9px", w: "48%", mb: "6px", bg: "welcome.sheetHeading", borderRadius: "1px" });
const WIDTHS = ["100%", "92%", "96%", "70%", "100%", "88%"];

/** Un foglio di carta con un titolo e sei righe, un po' storto */
function Sheet({ left, bottom, turn }: { left: string; bottom: string; turn: string }) {
  return (
    <div className={sheet} style={{ left, bottom, transform: `rotate(${turn})` }}>
      <span data-drawn className={heading} />
      {WIDTHS.map((w, i) => (
        <span key={i} data-drawn className={line} style={{ width: w }} />
      ))}
    </div>
  );
}
