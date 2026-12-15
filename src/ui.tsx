// Pezzi grafici comuni, dallo stile di design/Main.dc.html.
import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { css, cx } from "../styled-system/css";

// Gli oggetti *Raw servono per comporre: css(h2Raw, { fontSize: "34px" }) fa vincere la modifica,
// mentre accostare due classi con cx() lascia il risultato all'ordine del foglio di stile.
export const titleRaw = css.raw({ fontWeight: "semibold", letterSpacing: "title" });
export const title = css(titleRaw);

export const h2Raw = css.raw(titleRaw, { m: 0, fontSize: "36px", lineHeight: 1.1 });
export const h2 = css(h2Raw);

export const accent = css({ color: "primary" });

/** La colonna del contenuto, a destra della zona della stampante */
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

/** La colonna del contenuto accanto alla zona stretta (avvisi, Stampa, Scansione, Archivio) */
export const sectionMainRaw = css.raw(mainRaw, { gap: "18px", pt: "54px", px: "40px" });
export const sectionMain = css(sectionMainRaw);

/** Il titolo della colonna accanto alla zona stretta: "Stampa", "Scansione"… */
export const sectionTitle = css(h2Raw, { fontSize: "34px" });

/**
 * Zona della stampante a sinistra e contenuto a destra: 500 px per la zona
 * larga (Stato, tutto a posto), 340 per quella stretta. Con `animate` il
 * passaggio dall'una all'altra scorre.
 */
export function Layout({ wide, animate = false, children }: { wide?: boolean; animate?: boolean; children: ReactNode }) {
  return (
    <div
      className={css({ display: "grid", h: "100%" })}
      style={{
        gridTemplateColumns: wide ? "500px 1fr" : "340px 1fr",
        transition: animate ? "grid-template-columns .3s ease" : "none",
      }}
    >
      {children}
    </div>
  );
}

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

export const buttonPrimary = css({
  ...buttonBase,
  bg: "primary",
  color: "onPrimary",
  _hover: { _enabled: { bg: "primaryHover" } },
});

export const buttonSoft = css({
  ...buttonBase,
  bg: "soft",
  color: "primary",
  _hover: { _enabled: { bg: "softHover" } },
});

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
  w: "44px",
  h: "44px",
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

/** Pastiglia chiara sul blu: "Bassa", "Ferma"… */
export function Pill({
  children,
  tone = "sky",
  icon = <CircleAlert size={12} strokeWidth={2.5} aria-hidden="true" />,
}: {
  children: ReactNode;
  tone?: "sky" | "alert";
  icon?: ReactNode;
}) {
  return (
    <span
      className={css({
        display: "inline-flex",
        alignItems: "center",
        gap: "5px",
        borderRadius: "pill",
        px: "10px",
        py: "4px",
        fontSize: "12px",
        fontWeight: "semibold",
        lineHeight: 1.2,
        whiteSpace: "nowrap",
        bg: tone === "alert" ? "onPrussian.alert" : "onPrussian.sky",
        color: tone === "alert" ? "onPrussian.alertText" : "prussian",
      })}
    >
      {icon}
      {children}
    </span>
  );
}

/** Barra sottile del livello, sul blu di Prussia. */
export function LevelBar({ level, label, low }: { level: number | null; label: string; low: boolean }) {
  const value = level ?? 0;
  return (
    <div
      role="img"
      aria-label={level === null ? `${label}: livello sconosciuto` : `${label} al ${level} per cento`}
      className={css({ h: "4px", borderRadius: "2px", bg: "onPrussian.track" })}
    >
      <div
        style={{ width: `${value}%` }}
        className={css({
          h: "100%",
          borderRadius: "2px",
          bg: low ? "onPrussian.bar" : "onPrussian.sky",
          transition: "width .4s ease",
        })}
      />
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
