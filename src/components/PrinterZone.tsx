// La zona blu di Prussia a sinistra: parla della stampante con una parola.
import type { ReactNode } from "react";
import { ArrowRight, Moon } from "lucide-react";
import { css } from "../../styled-system/css";
import { token } from "../../styled-system/tokens";
import type { Ink } from "../lib/describe";
import { LevelBar, Pill, Spinner, title, titleRaw, TricolorDots } from "../ui";

export type Section = "stato" | "stampa" | "scansione" | "archivio";

/** Navigazione tra le sezioni: quelle non elencate in `available` arrivano più avanti */
export interface Nav {
  current: Section;
  available: Section[];
  go: (s: Section) => void;
  /**
   * Stampa o scansione in corso: "Cambia stampante" resta al suo posto,
   * spento, e questo è il perché (per esempio "Non durante una stampa")
   */
  locked?: string;
}

interface Props {
  /** "wide" (500 px, numeri grandi) o "compact" (340 px, con avvisi accanto) */
  variant: "wide" | "compact";
  caption: string;
  word: string;
  detail?: string;
  stopped?: boolean;
  /** In risparmio energetico: si sveglia da sola alla prossima stampa o scansione */
  powerSave?: boolean | null;
  inks?: Ink[];
  /** Livelli vecchi (stampante che non risponde): più tenui */
  stale?: boolean;
  showNav?: boolean;
  nav?: Nav;
  /** Rotella accanto alla parola (In stampa.) */
  busy?: boolean;
  onChangePrinter?: () => void;
  children?: ReactNode;
}

const NAV: { id: Section; label: string }[] = [
  { id: "stato", label: "Stato" },
  { id: "stampa", label: "Stampa" },
  { id: "scansione", label: "Scansione" },
  { id: "archivio", label: "Archivio" },
];

export function PrinterZone(props: Props) {
  const { variant, caption, word, detail, stopped, powerSave, inks = [], stale, showNav = true, nav, busy } = props;
  const current = nav?.current ?? "stato";
  const wide = variant === "wide";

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
      })}
      style={{ padding: wide ? "16px 44px 34px" : "16px 30px 28px" }}
    >
      <Rings />
      {/* spazio per i pulsanti rosso/giallo/verde della finestra */}
      <div className={css({ h: "12px", flexShrink: 0 })} />

      {showNav ? (
        <nav
          aria-label="Sezioni"
          className={css({ display: "flex", mt: "18px", position: "relative" })}
          style={{ gap: wide ? 26 : 18 }}
        >
          {NAV.map((item) =>
            item.id === current ? (
              <span key={item.id} aria-current="page" className={navLink(true)}>
                {item.label}
              </span>
            ) : nav?.available.includes(item.id) ? (
              <button key={item.id} type="button" onClick={() => nav.go(item.id)} className={navButton}>
                {item.label}
              </button>
            ) : (
              <span key={item.id} aria-disabled="true" title="Arriva in una prossima versione" className={navLink(false)}>
                {item.label}
              </span>
            ),
          )}
        </nav>
      ) : (
        <div className={css({ h: "44px", mt: "18px" })} />
      )}

      <div className={css({ position: "relative" })} style={{ marginTop: wide ? 52 : 44 }}>
        <span data-selectable className={css({ fontSize: "13px", color: "onPrussian.muted", letterSpacing: ".02em" })}>
          {caption}
        </span>
        <h1
          aria-live="polite"
          className={css(titleRaw, { m: 0, mt: "6px", letterSpacing: "display" })}
          style={wide ? { fontSize: 84, lineHeight: 1 } : { fontSize: 46, lineHeight: 1.02 }}
        >
          {word}
          {/* Dopo la parola: quando sparisce, la parola non si sposta */}
          {busy && (
            <span className={css({ display: "inline-flex", verticalAlign: "middle", ml: "10px", color: "onPrussian.bar" })}>
              <Spinner size={wide ? 44 : 26} />
            </span>
          )}
        </h1>
        {/* Annunciata come la parola quando compare o sparisce: la regione c'è
            sempre (vuota non occupa spazio), altrimenti il lettore di schermo
            non la sente. Non capitano insieme: il risparmio energetico si legge
            solo da ferma (idle) */}
        <div aria-live="polite">
          {(stopped || powerSave) && (
            <div className={css({ mt: "10px" })}>
              {stopped ? (
                <Pill tone="alert">Ferma</Pill>
              ) : (
                <Pill icon={<Moon size={12} strokeWidth={2.5} aria-hidden="true" />}>Risparmio energetico</Pill>
              )}
            </div>
          )}
        </div>
        {detail && (
          <p
            className={css({ m: 0, color: "onPrussian.soft", lineHeight: 1.5, maxW: "380px" })}
            style={wide ? { marginTop: 16, fontSize: 16 } : { marginTop: 12, fontSize: 14 }}
          >
            {detail}
          </p>
        )}
      </div>

      {props.children}

      {inks.length > 0 && (
        <div
          className={css({ mt: "auto", position: "relative", pt: "24px", transition: "opacity .3s" })}
          style={{ opacity: stale ? 0.55 : 1 }}
        >
          {wide ? <WideInks inks={inks} /> : <CompactInks inks={inks} />}
        </div>
      )}

      {(props.onChangePrinter || nav?.locked) && (
        <button
          type="button"
          onClick={props.onChangePrinter}
          disabled={!props.onChangePrinter}
          title={props.onChangePrinter ? undefined : nav?.locked}
          className={css({
            mt: inks.length > 0 ? "22px" : "auto",
            alignSelf: "flex-start",
            minH: "touch",
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            fontSize: "13px",
            fontWeight: "medium",
            color: "onPrussian.sky",
            bg: "transparent",
            border: 0,
            p: 0,
            position: "relative",
            textDecoration: "underline",
            textUnderlineOffset: "3px",
            _hover: { color: "onPrussian" },
            _disabled: { opacity: 0.45, cursor: "default", _hover: { color: "onPrussian.sky" } },
          })}
        >
          Cambia stampante
          <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

/** La riga sotto il link della sezione */
const ON_PRUSSIAN_LINE = `linear-gradient(${token.var("colors.onPrussian")},${token.var("colors.onPrussian")})`;

const navLink = (current: boolean) =>
  css({
    minH: "touch",
    display: "inline-flex",
    alignItems: "center",
    fontSize: "14px",
    fontWeight: "medium",
    color: current ? "onPrussian" : "onPrussian.muted",
    opacity: current ? 1 : 0.6,
    backgroundImage: ON_PRUSSIAN_LINE,
    backgroundPosition: "0 calc(100% - 10px)",
    backgroundRepeat: "no-repeat",
    backgroundSize: current ? "100% 1px" : "0 1px",
  });

// Sezione raggiungibile: chiara, la riga compare al passaggio del mouse
const navButton = css({
  minH: "touch",
  display: "inline-flex",
  alignItems: "center",
  fontSize: "14px",
  fontWeight: "medium",
  color: "onPrussian.muted",
  bg: "transparent",
  border: 0,
  p: 0,
  backgroundImage: ON_PRUSSIAN_LINE,
  backgroundPosition: "0 calc(100% - 10px)",
  backgroundRepeat: "no-repeat",
  backgroundSize: "0 1px",
  transition: "color .15s, background-size .2s",
  _hover: { color: "onPrussian", backgroundSize: "100% 1px" },
  _focusVisible: { color: "onPrussian", backgroundSize: "100% 1px" },
});

function InkName({ ink }: { ink: Ink }) {
  return (
    <span className={css({ fontSize: "13px", color: "onPrussian.muted", display: "flex", alignItems: "center", gap: "6px" })}>
      {ink.label}
      {ink.kind === "color" && <TricolorDots />}
    </span>
  );
}

const percent = (level: number | null) => (level === null ? "—" : `${level}%`);

function WideInks({ inks }: { inks: Ink[] }) {
  return (
    <div className={css({ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "32px" })}>
      {inks.map((ink) => (
        <div key={ink.label}>
          <InkName ink={ink} />
          <div className={css({ display: "flex", alignItems: "center", gap: "10px", mt: "4px" })}>
            <span className={title} style={{ fontSize: 54, lineHeight: 1 }}>
              {percent(ink.level)}
            </span>
            {ink.low && <Pill>Bassa</Pill>}
          </div>
          <div className={css({ mt: "12px" })}>
            <LevelBar level={ink.level} label={ink.label} low={ink.low} />
          </div>
          {ink.note && (
            <span className={css({ display: "block", mt: "8px", fontSize: "12px", color: "onPrussian.muted" })}>
              {ink.note}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

function CompactInks({ inks }: { inks: Ink[] }) {
  return (
    <div className={css({ display: "flex", flexDirection: "column", gap: "14px" })}>
      {inks.map((ink) => (
        <div key={ink.label}>
          <div className={css({ display: "flex", justifyContent: "space-between", alignItems: "baseline" })}>
            <InkName ink={ink} />
            <span className={css({ display: "flex", alignItems: "center", gap: "8px" })}>
              {ink.low && <Pill>Bassa</Pill>}
              <span className={title} style={{ fontSize: 24 }}>
                {percent(ink.level)}
              </span>
            </span>
          </div>
          <div className={css({ mt: "6px" })}>
            <LevelBar level={ink.level} label={ink.label} low={ink.low} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Rings() {
  return (
    <svg
      width="460"
      height="460"
      viewBox="0 0 460 460"
      fill="none"
      stroke={token.var("colors.onPrussian.sky")}
      aria-hidden="true"
      className={css({ position: "absolute", right: "-170px", bottom: "-150px", opacity: 0.09, pointerEvents: "none" })}
    >
      <circle cx="230" cy="230" r="80" />
      <circle cx="230" cy="230" r="138" />
      <circle cx="230" cy="230" r="195" />
    </svg>
  );
}
