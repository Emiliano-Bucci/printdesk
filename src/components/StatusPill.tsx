// La pillola di stato al centro della barra del titolo (tavole
// cp/scrivania-stato.html, cp/scrivania-instampa.html e cp/sistema.html): il
// pallino colorato, la parola, il dettaglio, le due cartucce piccole e la
// freccia. Un clic apre il riquadro con l'inchiostro, la stampa in corso e i
// collegamenti; Esc o un clic fuori lo chiudono e il fuoco torna alla pillola.
import { openUrl } from "@tauri-apps/plugin-opener";
import { ChevronDown, ExternalLink, FileText } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { css, cva, cx } from "../../styled-system/css";
import { token } from "../../styled-system/tokens";
import { inkPages, LOW_INK_PERCENT, type Ink } from "../lib/describe";
import type { StatusView } from "../lib/statusView";

/** Dove si comprano le cartucce della OfficeJet 3833 */
const CARTRIDGES_URL = "https://www.hp.com/it-it/shop/cartucce-inchiostro-hp-302";

interface Props {
  view: StatusView;
  /** "Stampante e manutenzione": la pagina Stampante */
  onPrinter: () => void;
  /** "Apri" sulla stampa in corso: l'editor sui passi della stampa */
  onOpenJob: () => void;
  /** Posizione e misura: la pillola sta al centro dello spazio accanto alla barra laterale */
  style?: CSSProperties;
}

/** Quello che prende il fuoco col clic */
const FOCUSABLE = "button, a[href], input, select, textarea, [tabindex], [contenteditable]";

const dot = cva({
  base: { w: "8px", h: "8px", borderRadius: "50%", flexShrink: 0 },
  variants: {
    tone: {
      ok: { bg: "pillDot.ok" },
      busy: { bg: "pillDot.busy" },
      warn: { bg: "pillDot.warn" },
      block: { bg: "pillDot.block" },
      idle: { bg: "pillDot.idle" },
    },
  },
});

export function StatusPill({ view, onPrinter, onOpenJob, style }: Props) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const { pill, inks, stale, progress, job } = view;
  // Senza risposta le cartucce non si mostrano: i livelli non sono di adesso
  const showInks = inks.length > 0 && !stale;

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      close(true);
    };
    // Un clic fuori chiude e il fuoco torna alla pillola; su un altro controllo va a lui
    const onDown = (e: MouseEvent) => {
      if (wrap.current && e.target instanceof Node && wrap.current.contains(e.target)) return;
      const onControl = e.target instanceof Element && e.target.closest(FOCUSABLE);
      // Su un punto qualunque il clic porterebbe il fuoco sul body
      if (!onControl) e.preventDefault();
      close(!onControl);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open, close]);

  return (
    <div ref={wrap} style={style} className={css({ position: "fixed", top: "2px", zIndex: 12 })}>
      <button
        ref={button}
        type="button"
        aria-label={`Stato della stampante: ${pill.word}${pill.detail ? `, ${pill.detail}` : ""}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((o) => !o)}
        data-open={open || undefined}
        className={pillClass}
      >
        <span data-part="dot" className={dot({ tone: pill.tone })} />
        {/* Un nodo nuovo per ogni stato: parole che cambiano non spostano niente di quello che c'era */}
        <span key={`${pill.word}|${pill.detail}`} className={css({ display: "flex", gap: "10px", minW: 0, overflow: "hidden" })}>
          <b data-part="word" className={css({ fontWeight: 650, minW: 0, overflow: "hidden", textOverflow: "ellipsis" })}>
            {pill.word}
          </b>
          {pill.detail && (
            // Si accorcia per primo: la parola resta intera finché il dettaglio ha spazio da cedere
            <span data-part="detail" className={css({ color: "muted", minW: 0, flexShrink: 100, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" })}>
              {pill.detail}
            </span>
          )}
        </span>
        <span className={css({ ml: "auto", display: "flex", gap: "4px", alignItems: "center", flexShrink: 0 })}>
          {showInks &&
            inks
              .filter((i) => i.kind !== "other")
              .map((ink) => <Cartridge key={ink.label} ink={ink} size="mini" part="cartridge" />)}
          <span data-part="arrow" className={css({ display: "flex", ml: "4px", color: "pillDot.idle" })}>
            <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
          </span>
        </span>
        {progress !== null && (
          <span data-part="progress" className={css({ position: "absolute", left: 0, right: 0, bottom: 0, h: "3px" })}>
            <span
              className={css({ display: "block", h: "100%", bg: "primary", transition: "width .4s ease" })}
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </span>
        )}
      </button>

      {open && (
        <div id={panelId} role="dialog" aria-label="Stato della stampante" className={panelClass}>
          {job && (
            <div className={jobClass}>
              <span className={css({ display: "grid", placeItems: "center", w: "34px", h: "42px", bg: "card", borderRadius: "sheet", color: "muted", flexShrink: 0 })}>
                <FileText size={18} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <span className={css({ flex: 1, minW: 0, display: "flex", flexDirection: "column" })}>
                <b className={css({ fontSize: "14px", fontWeight: 650, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" })}>
                  <bdi>{job.name}</bdi>
                </b>
                <span className={css({ fontSize: "13px", color: "muted" })}>{job.text}</span>
              </span>
              {job.open && (
                <button
                  type="button"
                  className={linkClass}
                  onClick={() => {
                    close(false);
                    onOpenJob();
                  }}
                >
                  Apri
                </button>
              )}
            </div>
          )}
          {showInks ? (
            <>
              <div className={css({ display: "flex", flexDirection: "column", gap: "14px" })}>
                {inks.map((ink) => (
                  <InkRow key={ink.label} ink={ink} />
                ))}
              </div>
              <p className={css({ m: 0, mt: "14px", pt: "12px", borderTop: "1px solid {colors.divider}", fontSize: "13px", color: "muted" })}>
                Le pagine sono una stima sulla resa dichiarata delle cartucce HP 302. La linea tratteggiata è il {LOW_INK_PERCENT}%: lì
                ti avvisiamo.
              </p>
            </>
          ) : (
            <p className={css({ m: 0, fontSize: "13px", color: "muted" })}>
              {stale ? "I livelli dell'inchiostro tornano quando la stampante risponde." : "Leggo i livelli dell'inchiostro."}
            </p>
          )}
          <div className={css({ display: "flex", justifyContent: "space-between", gap: "12px", mt: "12px" })}>
            <button
              type="button"
              className={linkClass}
              onClick={() => {
                close(false);
                onPrinter();
              }}
            >
              Stampante e manutenzione
            </button>
            <button type="button" className={linkClass} onClick={() => void openUrl(CARTRIDGES_URL)}>
              <ExternalLink size={16} strokeWidth={2} aria-hidden="true" />
              Cartucce HP 302
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** "Nero", "Colore": la tricromia nel riquadro si chiama col suo colore */
const inkLabel = (ink: Ink) => (ink.kind === "black" ? "Nero" : ink.kind === "color" ? "Colore" : ink.label);

function InkRow({ ink }: { ink: Ink }) {
  const pages = inkPages(ink);
  return (
    <div className={css({ display: "flex", alignItems: "center", gap: "14px" })}>
      <Cartridge ink={ink} size="big" />
      <div className={css({ flex: 1, minW: 0 })}>
        <b className={css({ display: "block", fontSize: "14px", fontWeight: 650 })}>{inkLabel(ink)}</b>
        {pages !== null && <span className={css({ fontSize: "13px", color: "muted", fontVariantNumeric: "tabular-nums" })}>≈ {pages} pagine</span>}
      </div>
      <b className={css({ fontSize: "26px", fontWeight: 650, letterSpacing: "-.02em", fontVariantNumeric: "tabular-nums", color: ink.low ? "error" : "text" })}>
        {ink.level === null ? "—" : `${ink.level}%`}
      </b>
    </div>
  );
}

/** La tricromia: ciano, magenta e giallo, l'unico posto con questi colori oltre ai puntini */
const TRICOLOR = `linear-gradient(90deg, ${token.var("colors.ink.cyan")} 0 33.4%, ${token.var("colors.ink.magenta")} 33.4% 66.7%, ${token.var("colors.ink.yellow")} 66.7%)`;

/** Una cartuccia disegnata: il livello che la riempie e la soglia tratteggiata del 20% */
function Cartridge({ ink, size, part }: { ink: Ink; size: "mini" | "big"; part?: "cartridge" }) {
  const mini = size === "mini";
  return (
    <span
      data-part={part}
      aria-hidden="true"
      className={cx(
        css({
          position: "relative",
          display: "block",
          flexShrink: 0,
          overflow: "hidden",
          bg: "zone",
          boxShadow: "inset 0 0 0 1.5px {colors.fieldBorder}",
        }),
        mini ? css({ w: "10px", h: "16px", borderRadius: "2px" }) : css({ w: "34px", h: "54px", borderRadius: "8px" }),
      )}
    >
      <i
        className={css({ position: "absolute", left: 0, right: 0, bottom: 0, display: "block" })}
        style={{ height: `${ink.level ?? 0}%`, background: ink.kind === "color" ? TRICOLOR : token.var("colors.text") }}
      />
      <b
        className={css({ position: "absolute", left: 0, right: 0, borderTop: "1.5px dashed {colors.fieldBorder}" })}
        style={{ bottom: `${LOW_INK_PERCENT}%` }}
      />
    </span>
  );
}

const pillClass = css({
  position: "relative",
  display: "flex",
  alignItems: "center",
  gap: "10px",
  h: "34px",
  // Larghezza fissa: le cartucce e la freccia restano ferme quando le parole cambiano
  w: "360px",
  px: "14px",
  borderRadius: "9px",
  bg: "card",
  border: "1px solid {colors.divider}",
  color: "text",
  fontSize: "13.5px",
  whiteSpace: "nowrap",
  overflow: "hidden",
  cursor: "pointer",
  _hover: { bg: "zone" },
  "&[data-open]": { bg: "zone" },
  _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "2px" },
});

const panelClass = css({
  position: "absolute",
  top: "calc(100% + 8px)",
  left: "50%",
  transform: "translateX(-50%)",
  w: "340px",
  p: "18px",
  bg: "card",
  color: "text",
  borderRadius: "card",
  boxShadow: "0 0 0 1px rgba(33,35,40,.08), 0 24px 50px -20px rgba(33,35,40,.45)",
  fontSize: "15px",
  lineHeight: 1.4,
});

const jobClass = css({
  display: "flex",
  alignItems: "center",
  gap: "12px",
  p: "12px",
  m: "-4px -4px 14px",
  borderRadius: "10px",
  bg: "prussian",
});

const linkClass = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  p: 0,
  border: 0,
  bg: "transparent",
  color: "primary",
  fontSize: "14px",
  fontWeight: "semibold",
  cursor: "pointer",
  borderRadius: "button",
  _hover: { textDecoration: "underline" },
  _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "2px" },
});
