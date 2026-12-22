// Gli elenchi della colonna destra della pagina Stampante (tavola
// cp/stampante.html, `.list` e `.li`): un titolo, una scheda bianca con le
// righe alte almeno 58 px, ognuna con l'icona, il titolo, la riga d'aiuto e un
// pulsante a destra. Ogni elenco è una regione con il nome del suo titolo.
import { useId, type ReactNode } from "react";
import { css } from "../../../styled-system/css";

export function PrinterList({ title, children, after }: { title: string; children: ReactNode; after?: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className={listTitle}>
        {title}
      </h3>
      <ul className={list}>{children}</ul>
      {after}
    </section>
  );
}

/** Il titolo dell'elenco (`h2.t` della tavola, a 15 px) */
const listTitle = css({ m: 0, mb: "4px", fontSize: "15px", fontWeight: 650, letterSpacing: "-.005em", lineHeight: 1.4 });

const list = css({
  m: 0,
  p: 0,
  listStyle: "none",
  bg: "card",
  border: "1px solid {colors.divider}",
  borderRadius: "10px",
  overflow: "hidden",
  "& > li": { borderBottom: "1px solid {colors.zone}" },
  "& > li:last-child": { borderBottom: 0 },
});

/** La riga: icona, testo e pulsante */
export const rowRaw = css.raw({
  display: "flex",
  alignItems: "center",
  gap: "14px",
  w: "100%",
  minH: "58px",
  p: "10px 16px",
  m: 0,
  border: 0,
  bg: "transparent",
  color: "text",
  font: "inherit",
  textAlign: "left",
  // La scheda taglia quello che sporge: l'anello del fuoco sta dentro la riga
  _focusVisible: { outline: "2px solid", outlineColor: "focusRing", outlineOffset: "-2px" },
});
export const row = css(rowRaw);

/** L'icona grigia a sinistra della riga */
export const rowIcon = css({ display: "flex", color: "muted", flexShrink: 0 });

/** Il blocco del testo: il titolo sopra, l'aiuto sotto */
export const rowText = css({ flex: 1, minW: 0 });
export const rowTitle = css({ display: "block", fontSize: "14px", fontWeight: 700 });
export const rowHint = css({ fontSize: "13px", color: "muted" });

const buttonBaseRaw = css.raw({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  flexShrink: 0,
  border: 0,
  borderRadius: "button",
  font: "inherit",
  fontWeight: "semibold",
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: "background {durations.ctl} {easings.ctl}, box-shadow {durations.ctl} {easings.ctl}",
});

/** Il pulsante secondario della tavola (`.btn.s`): bianco con il filetto, alto 38 px */
export const buttonRaw = css.raw(buttonBaseRaw, {
  h: "38px",
  px: "16px",
  fontSize: "14px",
  bg: "ctl.surface",
  color: "text",
  boxShadow: "inset 0 0 0 1px {colors.ctl.line}",
  "&:hover:enabled": { bg: "ctl.secondaryHover", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  "&:active:enabled, &:active:hover:enabled": { bg: "ctl.secondaryActive", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  _disabled: { bg: "ctl.off", color: "ctl.offText", boxShadow: "none", cursor: "not-allowed" },
});
export const button = css(buttonRaw);

/** Il pulsante principale della tavola (`.btn.p`), alto 38 px */
export const buttonMain = css(buttonBaseRaw, {
  h: "38px",
  px: "16px",
  fontSize: "14px",
  bg: "primary",
  color: "onPrimary",
  "&:hover:enabled": { bg: "primaryHover" },
  "&:active:enabled, &:active:hover:enabled": { bg: "ctl.primaryActive" },
  _disabled: { bg: "ctl.off", color: "ctl.offText", cursor: "not-allowed" },
});

/** Il pulsante della riga: lo stesso, più basso */
export const rowButton = css(buttonRaw, { h: "32px", fontSize: "13px" });

/** Il pulsante di testo della tavola (`.btn.g` senza margini) */
export const ghostRaw = css.raw(buttonBaseRaw, {
  h: "38px",
  p: 0,
  fontSize: "14px",
  bg: "transparent",
  color: "ctl.ghostText",
  transition: "color {durations.ctl} {easings.ctl}",
  "&:hover:enabled": { color: "ctl.ghostHover" },
  "&:active:enabled, &:active:hover:enabled": { color: "ctl.ghostActive" },
  _disabled: { color: "ctl.offText", bg: "transparent", cursor: "not-allowed" },
});
export const ghost = css(ghostRaw);
