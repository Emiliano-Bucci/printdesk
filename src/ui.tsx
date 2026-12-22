// Pezzi grafici comuni, dallo stile di design/proposte-ux/stile.css.
import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { css, cva, cx, sva } from "../styled-system/css";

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
export const mainStyle = css(mainRaw);

/**
 * Le pagine accanto alla barra laterale: Scrivania e Stampante. Cominciano
 * sotto la barra del titolo (Shell), con lo spazio della `.body` delle tavole
 */
export const sectionMainRaw = css.raw(mainRaw, { gap: "18px", pt: "32px", px: "40px" });
export const sectionMain = css(sectionMainRaw);

/** Un po' meno spazio in fondo: la colonna delle impostazioni di Scansione sta nella finestra */
export const sectionMainTight = css(sectionMainRaw, { pb: "30px" });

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
// solo il colore del testo; spento è un fondo piatto con il testo a 4,5:1,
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
  transition: "background .15s, box-shadow .15s",
  _disabled: { bg: "ctl.off", color: "ctl.offText", boxShadow: "none", cursor: "not-allowed" },
} as const;

/** Pulsante di testo: "Tutti i documenti", "Cambia stampante", "Dettagli". Sopra e premuto hanno un fondo */
export const textLink = cva({
  base: {
    minH: "touch",
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    border: 0,
    borderRadius: "button",
    bg: "transparent",
    // Il fondo di sopra e premuto sporge di 8 px: il testo resta dov'era
    px: "8px",
    mx: "-8px",
    fontWeight: "semibold",
    transition: "background .15s",
    _disabled: { color: "ctl.offText", bg: "transparent", cursor: "default" },
  },
  variants: {
    surface: {
      card: { fontSize: "14px", color: "ctl.ghostText", "&:hover:enabled": { bg: "ctl.ghostHover" }, "&:active:enabled, &:active:hover:enabled": { bg: "ctl.ghostActive" } },
      prussian: { fontSize: "13px", color: "onPrussian.sky", "&:hover:enabled": { bg: "onPrussian.hover" }, "&:active:enabled, &:active:hover:enabled": { bg: "onPrussian.pressed" } },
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

/** Il comando principale di un pannello, a tutta larghezza: "Apri" in Documenti */
export const buttonPrimaryBig = css(buttonPrimaryRaw, { w: "100%", minH: "48px", fontSize: "16px" });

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

export const buttonSoftRaw = css.raw({
  ...buttonBase,
  bg: "soft",
  color: "ctl.ghostText",
  "&:hover:enabled": { bg: "softHover" },
  "&:active:enabled, &:active:hover:enabled": { bg: "ctl.lineHover" },
});
export const buttonSoft = css(buttonSoftRaw);

/**
 * Il campo di testo (e i menu nativi). Sopra scurisce il filetto, a fuoco
 * diventa blu con un alone (anche col clic: si scrive lì), con un errore
 * (`aria-invalid`) è rosso
 */
export const field = css({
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
  transition: "border-color .15s, box-shadow .15s",
  "&:hover:enabled:not(:focus)": { borderColor: "ctl.fieldLineHover" },
  "&:focus, &:focus:hover": {
    outline: "none",
    borderColor: "focusRing",
    boxShadow: "inset 0 0 0 1px {colors.focusRing}, 0 0 0 3px {colors.ctl.fieldHalo}",
  },
  "&[aria-invalid=true], &[aria-invalid=true]:hover:enabled:not(:focus)": { borderColor: "error" },
  _disabled: { bg: "ctl.fieldOff", borderColor: "divider", color: "ctl.offText", cursor: "not-allowed" },
});

/** Un menu che si apre (pulsante con la freccia): "A4, comune". Aperto (`aria-expanded`) ha il filetto blu */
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
  transition: "background .15s, box-shadow .15s",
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
  transition: "background .15s",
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
  transition: "transform .15s",
  "[aria-checked=true] > &": { transform: "translateX(14px)" },
  ":disabled > &": { bg: "ctl.switchKnobOff", boxShadow: "none" },
});

/** La casella (`<input type="checkbox">`): accesa è blu con il segno bianco */
export const checkbox = css({
  appearance: "none",
  flexShrink: 0,
  m: 0,
  w: "18px",
  h: "18px",
  borderRadius: "5px",
  bg: "ctl.field",
  boxShadow: "inset 0 0 0 1.5px {colors.ctl.checkLine}",
  backgroundPosition: "center",
  backgroundRepeat: "no-repeat",
  backgroundSize: "12px",
  transition: "background-color .15s, box-shadow .15s",
  "&:hover:enabled:not(:checked)": { boxShadow: "inset 0 0 0 1.5px {colors.ctl.checkLineHover}" },
  "&:checked": {
    bg: "primary",
    boxShadow: "none",
    backgroundImage:
      "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E\")",
  },
  "&:checked:hover:enabled": { bg: "primaryHover" },
  _disabled: { bg: "ctl.checkOff", boxShadow: "inset 0 0 0 1.5px {colors.ctl.checkOffLine}", cursor: "not-allowed" },
});

/** La riga di un elenco che si sceglie: scelta (`aria-current="true"`) ha la riga blu a sinistra */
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
  transition: "background .15s",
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

/** I tre puntini della tricromia: l'unico posto con ciano, magenta e giallo. */
export function TricolorDots() {
  const dot = css({ w: "6px", h: "6px", borderRadius: "50%" });
  return (
    <i aria-hidden="true" className={css({ display: "inline-flex", gap: "2px" })}>
      <b className={cx(dot, css({ bg: "ink.cyan" }))} />
      <b className={cx(dot, css({ bg: "ink.magenta" }))} />
      <b className={cx(dot, css({ bg: "ink.yellow" }))} />
    </i>
  );
}

/** Pastiglia: "Bassa", "Ferma", "Risparmio energetico". Sul blu della barra o su una scheda chiara */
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

const levelBar = sva({
  slots: ["track", "bar"],
  base: { bar: { h: "100%", transition: "width .4s ease" } },
  variants: {
    surface: {
      prussian: { track: { h: "4px", borderRadius: "2px", bg: "onPrussian.track" }, bar: { borderRadius: "2px", bg: "onPrussian.sky" } },
      card: { track: { h: "6px", borderRadius: "3px", bg: "soft", overflow: "hidden" }, bar: { borderRadius: "3px", bg: "primary" } },
    },
    low: { true: {}, false: {} },
  },
  compoundVariants: [
    { surface: "prussian", low: true, css: { bar: { bg: "onPrussian.bar" } } },
    { surface: "card", low: true, css: { bar: { bg: "error" } } },
  ],
});

/** Il livello di un inchiostro. Basso lo dice anche a parole, non solo col colore */
export function LevelBar({ level, label, low, surface = "prussian" }: { level: number | null; label: string; low: boolean; surface?: Surface }) {
  const c = levelBar({ surface, low });
  return (
    <div
      role="img"
      aria-label={level === null ? `${label}: livello sconosciuto` : `${label} al ${level} per cento${low ? ", bassa" : ""}`}
      className={c.track}
    >
      <div style={{ width: `${level ?? 0}%` }} className={c.bar} />
    </div>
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
