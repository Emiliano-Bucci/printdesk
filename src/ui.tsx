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
  transition: "background .15s, opacity .15s",
  _disabled: { opacity: 0.6 },
} as const;

/** Pulsante che sembra un collegamento: "Tutti i documenti", "Cambia stampante", "Dettagli" */
export const textLink = cva({
  base: {
    minH: "touch",
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    border: 0,
    bg: "transparent",
    p: 0,
    fontWeight: "semibold",
    textUnderlineOffset: "3px",
    _hover: { textDecoration: "underline" },
    _disabled: { opacity: 0.45, cursor: "default", _hover: { textDecoration: "none" } },
    _focusVisible: { outline: "2px solid", outlineOffset: "2px" },
  },
  variants: {
    surface: {
      card: { fontSize: "14px", color: "primary", _focusVisible: { outlineColor: "primary" } },
      prussian: { fontSize: "13px", color: "onPrussian.sky", _hover: { color: "onPrussian" }, _focusVisible: { outlineColor: "onPrussian.sky" } },
    },
  },
  defaultVariants: { surface: "card" },
});

export const buttonPrimaryRaw = css.raw({
  ...buttonBase,
  bg: "primary",
  color: "onPrimary",
  _hover: { _enabled: { bg: "primaryHover" } },
});
export const buttonPrimary = css(buttonPrimaryRaw);

/** Il comando principale di un pannello, a tutta larghezza: "Apri" in Documenti */
export const buttonPrimaryBig = css(buttonPrimaryRaw, { w: "100%", minH: "48px", fontSize: "16px" });

export const buttonSoftRaw = css.raw({
  ...buttonBase,
  bg: "soft",
  color: "primary",
  _hover: { _enabled: { bg: "softHover" } },
});
export const buttonSoft = css(buttonSoftRaw);

export const field = css({
  boxSizing: "border-box",
  minH: "touch",
  border: "1.5px solid",
  borderColor: "fieldBorder",
  borderRadius: "field",
  bg: "card",
  color: "text",
  fontSize: "15px",
  px: "12px",
  w: "100%",
  _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "1px" },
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
