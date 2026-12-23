// Pezzi grafici comuni, dalla tavola design/proposte-ux/cp/sistema.html.
import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { css, cva, cx } from "../styled-system/css";

// Gli oggetti *Raw servono per comporre: css(h2Raw, { fontSize: "34px" }) fa vincere la modifica,
// mentre accostare due classi con cx() lascia il risultato all'ordine del foglio di stile.
export const titleRaw = css.raw({ fontWeight: "semibold", letterSpacing: "title" });
export const title = css(titleRaw);

export const h2Raw = css.raw(titleRaw, { m: 0, fontSize: "36px", lineHeight: 1.1 });
export const h2 = css(h2Raw);

export const accent = css({ color: "primary" });

/** La colonna del contenuto, a destra della barra laterale (e la ricerca, a tutta finestra) */
export const mainRaw = css.raw({
  bg: "zone",
  display: "flex",
  flexDirection: "column",
  minW: 0,
  overflowY: "auto",
  px: "44px",
  pt: "66px",
  pb: "34px",
});

/**
 * Le pagine accanto alla barra laterale: Scrivania e Stampante. Cominciano
 * sotto la barra del titolo (Shell), con lo spazio della `.body` delle tavole
 */
export const sectionMainRaw = css.raw(mainRaw, { gap: "18px", pt: "32px", px: "40px" });

/** Il titolo della pagina: "Stampa", "Scansione", "Documenti"… */
export const sectionTitle = css(h2Raw, { fontSize: "34px" });
/** Lo stesso titolo nel pannello stretto dell'editor: l'avanzamento, l'avviso, com'è andata */
export const panelTitle = css(h2Raw, { fontSize: "26px" });

export const label = css({
  fontSize: "13px",
  fontWeight: "semibold",
  letterSpacing: "label",
  textTransform: "uppercase",
  color: "muted",
  m: 0,
});

export const cardRaw = css.raw({
  bg: "card",
  borderRadius: "card",
  p: "20px",
  display: "flex",
  flexDirection: "column",
  gap: "14px",
});
export const card = css(cardRaw);

// Gli stati dei controlli seguono le tavole cp/stati.html e cp/stati-scuro.html
// (valori nel catalogo, docs/design/catalogo/sistema.md, «Stati dei controlli»):
// sopra, premuto, scelto e spento cambiano sempre uno sfondo o un bordo, mai
// solo il colore del testo (salvo i pulsanti testuali, `textLink`: sopra e
// premuto cambiano solo quello); spento è un fondo piatto con il testo a 4,5:1,
// senza trasparenze. L'anello del fuoco da tastiera è quello globale
// (panda.config.ts, `:focus-visible`). I selettori sono scritti per esteso
// così premuto vince su sopra (una pseudoclasse in più) e lo stato scelto resta
// tale sotto il puntatore; i filetti sono ombre interne (`inset`), che non
// spostano il contenuto. Tutto letterale: Panda estrae gli stili senza eseguire il codice.

const buttonBase = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  border: 0,
  borderRadius: "button",
  px: "20px",
  minH: "touch",
  fontSize: "15px",
  fontWeight: "semibold",
  textDecoration: "none",
  whiteSpace: "nowrap",
  transition: "background {durations.ctl} {easings.ctl}, box-shadow {durations.ctl} {easings.ctl}",
  _disabled: { bg: "ctl.off", color: "ctl.offText", boxShadow: "none", cursor: "not-allowed" },
} as const;

/** Pulsante di testo: "Tutti i documenti", "Cambia stampante", "Dettagli". Sopra e premuto cambia solo il colore di testo e icona */
export const textLink = cva({
  base: {
    minH: "touch",
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    border: 0,
    borderRadius: "button",
    bg: "transparent",
    // 8 px di lato per il bersaglio e l'anello del fuoco; il margine negativo tiene il testo dov'era
    px: "8px",
    mx: "-8px",
    fontWeight: "semibold",
    transition: "color {durations.ctl} {easings.ctl}",
    _disabled: { color: "ctl.offText", bg: "transparent", cursor: "default" },
  },
  variants: {
    surface: {
      card: { fontSize: "14px", color: "ctl.ghostText", "&:hover:enabled": { color: "ctl.ghostHover" }, "&:active:enabled, &:active:hover:enabled": { color: "ctl.ghostActive" } },
      prussian: { fontSize: "13px", color: "onPrussian.sky", "&:hover:enabled": { color: "ctl.ghostHover" }, "&:active:enabled, &:active:hover:enabled": { color: "ctl.ghostActive" } },
    },
  },
  defaultVariants: { surface: "card" },
});

export const buttonPrimaryRaw = css.raw({
  ...buttonBase,
  bg: "primary",
  color: "onPrimary",
  "&:hover:enabled": { bg: "primaryHover" },
  "&:active:enabled, &:active:hover:enabled": { bg: "ctl.primaryActive" },
});
export const buttonPrimary = css(buttonPrimaryRaw);

/** Pulsante secondario: bianco con filetto ("Modifica") */
export const buttonSecondaryRaw = css.raw({
  ...buttonBase,
  bg: "ctl.surface",
  color: "text",
  boxShadow: "inset 0 0 0 1px {colors.ctl.line}",
  "&:hover:enabled": { bg: "ctl.secondaryHover", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  "&:active:enabled, &:active:hover:enabled": { bg: "ctl.secondaryActive", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
});
export const buttonSecondary = css(buttonSecondaryRaw);

/** Pulsante di pericolo: "Annulla" una stampa, "Sposta nel Cestino" */
export const buttonDangerRaw = css.raw({
  ...buttonBase,
  bg: "ctl.surface",
  color: "error",
  boxShadow: "inset 0 0 0 1px {colors.ctl.dangerLine}",
  "&:hover:enabled": { bg: "ctl.dangerHover" },
  "&:active:enabled, &:active:hover:enabled": { bg: "ctl.dangerActive", boxShadow: "inset 0 0 0 1px {colors.ctl.dangerLineActive}" },
});
export const buttonDanger = css(buttonDangerRaw);

// I pulsanti delle tavole (`.btn`): 38 px, 14 px semibold, angoli di 8
export const boardButtonRaw = css.raw({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  h: "38px",
  px: "16px",
  border: 0,
  borderRadius: "button",
  fontSize: "14px",
  fontWeight: "semibold",
  lineHeight: 1.4,
  whiteSpace: "nowrap",
  transition: "background {durations.ctl} {easings.ctl}, box-shadow {durations.ctl} {easings.ctl}",
  // Solo spento davvero: _disabled di Panda prende anche aria-disabled (Rinomina con il nome già usato)
  "&:disabled": { bg: "ctl.off", color: "ctl.offText", boxShadow: "none", cursor: "not-allowed" },
});
export const boardGhostRaw = css.raw(boardButtonRaw, {
  bg: "transparent",
  color: "ctl.ghostText",
  px: "8px",
  transition: "color {durations.ctl} {easings.ctl}",
  "&:hover:enabled": { color: "ctl.ghostHover" },
  "&:active:enabled, &:active:hover:enabled": { color: "ctl.ghostActive" },
});

export const buttonSoftRaw = css.raw({
  ...buttonBase,
  bg: "soft",
  color: "ctl.ghostText",
  "&:hover:enabled": { bg: "softHover" },
  "&:active:enabled, &:active:hover:enabled": { bg: "softActive" },
});
export const buttonSoft = css(buttonSoftRaw);

/**
 * Il campo di testo (e i menu nativi). Sopra scurisce il filetto, a fuoco
 * diventa del primario con un alone (anche col clic: si scrive lì), con un errore
 * (`aria-invalid`) è rosso
 */
export const fieldRaw = css.raw({
  boxSizing: "border-box",
  minH: "touch",
  border: "1px solid",
  borderColor: "ctl.fieldLine",
  borderRadius: "field",
  bg: "ctl.field",
  color: "text",
  fontSize: "15px",
  px: "12px",
  w: "100%",
  transition: "border-color {durations.ctl} {easings.ctl}, box-shadow {durations.ctl} {easings.ctl}",
  "&:hover:enabled:not(:focus)": { borderColor: "ctl.fieldLineHover" },
  "&:focus, &:focus:hover": {
    outline: "none",
    borderColor: "focusRing",
    boxShadow: "inset 0 0 0 1px {colors.focusRing}, 0 0 0 3px {colors.ctl.fieldHalo}",
  },
  "&[aria-invalid=true], &[aria-invalid=true]:hover:enabled:not(:focus)": { borderColor: "error" },
  _disabled: { bg: "ctl.fieldOff", borderColor: "divider", color: "ctl.offText", cursor: "not-allowed" },
});
export const field = css(fieldRaw);

/** Il campo «Cerca per nome», con la lente: l'etichetta `searchField` intorno a un `<input type="search">` */
export const searchField = css({
  boxSizing: "border-box",
  w: "220px",
  h: "34px",
  flexShrink: 0,
  display: "flex",
  alignItems: "center",
  gap: "8px",
  px: "10px",
  bg: "ctl.field",
  borderRadius: "field",
  boxShadow: "inset 0 0 0 1px {colors.ctl.line}",
  color: "muted",
  fontSize: "14px",
  cursor: "text",
  transition: "box-shadow {durations.ctl} {easings.ctl}",
  "&:hover:not(:focus-within)": { boxShadow: "inset 0 0 0 1px {colors.ctl.fieldLineHover}" },
  _focusWithin: { boxShadow: "inset 0 0 0 2px {colors.focusRing}" },
});

export const searchInput = css({
  flex: 1,
  minW: 0,
  border: 0,
  p: 0,
  m: 0,
  bg: "transparent",
  color: "text",
  fontSize: "14px",
  lineHeight: 1.4,
  appearance: "none",
  outline: "none",
  _placeholder: { color: "muted", opacity: 1 },
  _focusVisible: { outline: "none" },
  "&::-webkit-search-decoration": { appearance: "none" },
  "&::-webkit-search-cancel-button": { appearance: "none" },
});

/** Un menu che si apre (pulsante con la freccia): "A4, comune". Aperto (`aria-expanded`) ha il filetto del primario */
export const menuButton = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  minH: "36px",
  px: "12px",
  border: 0,
  borderRadius: "field",
  bg: "ctl.surface",
  color: "text",
  fontSize: "14px",
  whiteSpace: "nowrap",
  boxShadow: "inset 0 0 0 1px {colors.ctl.line}",
  transition: "background {durations.ctl} {easings.ctl}, box-shadow {durations.ctl} {easings.ctl}",
  "&:hover:enabled": { bg: "ctl.menuHover", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  "&:active:enabled, &:active:hover:enabled": { bg: "ctl.menuActive", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  "&[aria-expanded=true], &[aria-expanded=true]:hover:enabled": { bg: "ctl.menuOpen", boxShadow: "inset 0 0 0 2px {colors.focusRing}" },
  _disabled: { bg: "ctl.fieldOff", color: "ctl.offText", boxShadow: "inset 0 0 0 1px {colors.divider}", cursor: "not-allowed" },
});

/** L'interruttore (`role="switch"`): la guida è il pulsante, la manopola `switchKnob` sta dentro */
export const switchTrack = css({
  position: "relative",
  flexShrink: 0,
  w: "36px",
  h: "22px",
  p: 0,
  border: 0,
  borderRadius: "pill",
  bg: "ctl.switchTrack",
  transition: "background {durations.ctl} {easings.ctl}",
  // Il bersaglio resta grande quanto un dito, anche se l'interruttore è più piccolo
  _before: { content: '""', position: "absolute", inset: "-11px -4px" },
  "&:hover:enabled:not([aria-checked=true])": { bg: "ctl.switchHover" },
  "&[aria-checked=true]": { bg: "primary" },
  "&[aria-checked=true]:hover:enabled": { bg: "primaryHover" },
  _disabled: { bg: "ctl.switchOff", cursor: "not-allowed" },
});
export const switchKnob = css({
  position: "absolute",
  top: "3px",
  left: "3px",
  w: "16px",
  h: "16px",
  borderRadius: "50%",
  bg: "#FFFFFF",
  boxShadow: "knob",
  transition: "transform {durations.ctl} {easings.ctl}",
  "[aria-checked=true] > &": { bg: "onPrimary", transform: "translateX(14px)" },
  ":disabled > &": { bg: "ctl.switchKnobOff", boxShadow: "none" },
});

/** La casella (`<input type="checkbox">`): accesa ha il fondo primario e il segno di `onPrimary` */
export const checkboxRaw = css.raw({
  appearance: "none",
  flexShrink: 0,
  m: 0,
  w: "18px",
  h: "18px",
  borderRadius: "5px",
  // Sempre backgroundColor: `bg` azzera misura e posto della spunta, o la toglie
  backgroundColor: "ctl.field",
  boxShadow: "inset 0 0 0 1.5px {colors.ctl.checkLine}",
  backgroundPosition: "center",
  backgroundRepeat: "no-repeat",
  backgroundSize: "12px",
  transition: "background-color {durations.ctl} {easings.ctl}, box-shadow {durations.ctl} {easings.ctl}",
  "&:hover:enabled:not(:checked)": { boxShadow: "inset 0 0 0 1.5px {colors.ctl.checkLineHover}" },
  "&:checked": {
    backgroundColor: "primary",
    boxShadow: "none",
    // File e non immagini data: la CSP dell'app (img-src) le bloccherebbe e la spunta non si vedrebbe.
    // Un disegno non può leggere un token: ogni file ha scritto il suo colore (onPrimary, ctl.offText)
    backgroundImage: { base: "url(/spunta.svg)", _dark: "url(/spunta-scura.svg)" },
  },
  "&:checked:hover:enabled": { backgroundColor: "primaryHover" },
  _disabled: { backgroundColor: "ctl.checkOff", boxShadow: "inset 0 0 0 1.5px {colors.ctl.checkOffLine}", cursor: "not-allowed" },
  // Spenta e spuntata: il segno prende il valore di ctl.offText, chiaro e scuro
  "&:disabled:checked": { backgroundImage: { base: "url(/spunta-spenta.svg)", _dark: "url(/spunta-spenta-scura.svg)" } },
});
export const checkbox = css(checkboxRaw);

/** La riga di un elenco che si sceglie: scelta (`aria-current="true"`) ha la riga del primario a sinistra */
export const listRow = css({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  w: "100%",
  minH: "40px",
  px: "12px",
  border: 0,
  bg: "card",
  color: "text",
  textAlign: "left",
  fontSize: "14px",
  transition: "background {durations.ctl} {easings.ctl}",
  "&:hover:enabled": { bg: "ctl.rowHover" },
  "&:active:enabled, &:active:hover:enabled": { bg: "ctl.rowActive" },
  "&[aria-current=true], &[aria-current=true]:hover:enabled": { bg: "ctl.rowOn", boxShadow: "inset 3px 0 0 {colors.focusRing}" },
  _disabled: { color: "ctl.offText", cursor: "not-allowed" },
});

export const iconTile = css({
  w: "touch",
  h: "touch",
  borderRadius: "field",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
  bg: "zone",
  color: "primary",
});

/** Pastiglia: "Bassa", "Ferma", "Risparmio energetico". Sul fondo della barra o su una scheda chiara */
const pill = cva({
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: "5px",
    borderRadius: "pill",
    fontWeight: "semibold",
    lineHeight: 1.2,
    whiteSpace: "nowrap",
  },
  variants: {
    surface: {
      prussian: { px: "10px", py: "4px", fontSize: "12px" },
      card: { px: "12px", py: "6px", fontSize: "13px", gap: "6px" },
    },
    tone: { sky: {}, alert: {} },
  },
  compoundVariants: [
    { surface: "prussian", tone: "sky", css: { bg: "onPrussian.sky", color: "prussian" } },
    { surface: "prussian", tone: "alert", css: { bg: "onPrussian.alert", color: "onPrussian.alertText" } },
    { surface: "card", tone: "sky", css: { bg: "zone", color: "primary" } },
    { surface: "card", tone: "alert", css: { bg: "errorSoft", color: "error" } },
  ],
});

export type Surface = "prussian" | "card";

export function Pill({
  children,
  tone = "sky",
  surface = "prussian",
  icon = <CircleAlert size={12} strokeWidth={2.5} aria-hidden="true" />,
  className,
}: {
  children: ReactNode;
  tone?: "sky" | "alert";
  surface?: Surface;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <span className={cx(pill({ surface, tone }), className)}>
      {icon}
      {children}
    </span>
  );
}

/** Piccolo cerchio che gira, per le attese. */
export function Spinner({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      aria-hidden="true"
      className={css({ animation: "spin 0.9s linear infinite", flexShrink: 0 })}
    >
      <path d="M21 12a9 9 0 1 1-6.2-8.6" />
    </svg>
  );
}
