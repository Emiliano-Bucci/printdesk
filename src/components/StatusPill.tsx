// La pillola di stato al centro della barra del titolo (tavole
// cp/scrivania-stato.html, cp/scrivania-instampa.html e cp/sistema.html): il
// pallino colorato, la parola, il dettaglio, le due cartucce piccole e la
// freccia. Un clic apre il riquadro con l'inchiostro, la stampa in corso e i
// collegamenti; Esc o un clic fuori lo chiudono e il fuoco torna alla pillola.
import { openUrl } from "@tauri-apps/plugin-opener";
import { ChevronDown, ExternalLink } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { css, cva, cx } from "../../styled-system/css";
import { token } from "../../styled-system/tokens";
import { CARTRIDGES_URL, inkPages, LOW_INK_PERCENT, type Ink } from "../lib/describe";
import type { StatusView } from "../lib/statusView";

interface Props {
  view: StatusView;
  /** "Stampante e manutenzione": la pagina Stampante */
  onPrinter: () => void;
  /** "Apri" sulla stampa in corso: l'editor sui passi della stampa */
  onOpenJob: () => void;
  /** Posizione e misura: la pillola sta al centro dello spazio accanto alla barra laterale */
  style?: CSSProperties;
  /** Fuori dall'editor il pulsante è più largo: c'è posto per la pillola più
   *  lunga delle pagine. Nell'editor resta stretto, accanto al nome del file */
  wide?: boolean;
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

export function StatusPill({ view, onPrinter, onOpenJob, style, wide = false }: Props) {
  const [open, setOpen] = useState(false);
  const spoken = [view.pill.file, view.pill.detail].filter(Boolean).join(" ");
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
    <div ref={wrap} style={style} className={css({ position: "fixed", top: "9px", zIndex: 12 })}>
      <button
        ref={button}
        type="button"
        aria-label={`Stato della stampante: ${pill.word}${spoken ? `, ${spoken}` : ""}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((o) => !o)}
        className={pillButton({ wide })}
      >
        {/* La pillola che si vede, larga quanto le sue parole (almeno 300 px) e
            centrata nel pulsante, che ha una misura fissa */}
        <span data-part="face" className={faceClass}>
          <span data-part="dot" className={dot({ tone: pill.tone })} />
          {/* Un nodo nuovo per ogni stato: le parole e le cartucce accanto si
              ridispongono, quello che c'era non si sposta */}
          <span key={`${pill.word}|${spoken}`} className={css({ display: "flex", gap: "10px", minW: 0, overflow: "hidden" })}>
            {/* Accanto al nome di un file cede solo il nome: anche una frazione di pixel tolta alla parola le metterebbe i puntini */}
            <b data-part="word" className={css({ fontWeight: 650, minW: 0, flexShrink: pill.file ? 0 : 1, overflow: "hidden", textOverflow: "ellipsis" })}>
              {pill.word}
            </b>
            {pill.detail && (
              // Si accorcia per primo: la parola resta intera finché il dettaglio ha spazio da cedere
              <span data-part="detail" className={pill.file ? detailWithFile : detailClass}>
                {pill.file && <bdi className={css({ minW: 0, overflow: "hidden", textOverflow: "ellipsis" })}>{pill.file}</bdi>}
                {pill.file ? <span className={css({ flexShrink: 0, whiteSpace: "pre" })}> {pill.detail}</span> : pill.detail}
              </span>
            )}
          </span>
          <span
            key={`${pill.word}|${spoken}|${showInks}`}
            className={css({ ml: "auto", display: "flex", gap: "4px", alignItems: "center", flexShrink: 0 })}
          >
            {showInks &&
              inks
                .filter((i) => i.kind !== "other")
                .map((ink) => <Cartridge key={ink.label} ink={ink} size="mini" part="cartridge" />)}
            <span data-part="arrow" className={css({ display: "flex", ml: "4px", color: "pill.arrow" })}>
              <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
            </span>
          </span>
          {progress !== null && (
            <span data-part="progress" className={css({ position: "absolute", left: 0, right: 0, bottom: 0, h: "3px" })}>
              <span
                className={css({ display: "block", h: "100%", bg: "pill.progress", transition: "width .4s ease" })}
                style={{ width: `${Math.round(progress * 100)}%` }}
              />
            </span>
          )}
        </span>
      </button>

      {open && (
        <div id={panelId} role="dialog" aria-label="Stato della stampante" className={panelClass}>
          {job && (
            <div className={jobClass}>
              {/* Il foglio disegnato: una riga di titolo e tre di testo */}
              <span aria-hidden="true" className={sheetClass}>
                <span className={css({ h: "3px", w: "60%", bg: "popover.sheetHeading", borderRadius: "1px" })} />
                <span className={sheetLine} />
                <span className={sheetLine} />
                <span className={sheetLine} style={{ width: "70%" }} />
              </span>
              <span className={css({ flex: 1, minW: 0, display: "flex", flexDirection: "column" })}>
                <b className={css({ fontSize: "14px", fontWeight: 650, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" })}>
                  <bdi>{job.name}</bdi>
                </b>
                {/* Sul rigo del riquadro (15 px × 1,4), anche se il testo è più piccolo */}
                <span className={css({ display: "block" })}>
                  <span className={css({ fontSize: "13px", color: "muted", fontVariantNumeric: "tabular-nums" })}>{job.text}</span>
                </span>
                {progress !== null && (
                  <span className={css({ display: "block", mt: "6px", h: "4px", borderRadius: "2px", bg: "popover.jobTrack", overflow: "hidden" })}>
                    <span
                      className={css({ display: "block", h: "100%", bg: "pill.progress", borderRadius: "2px", transition: "width .4s ease" })}
                      style={{ width: `${Math.round(progress * 100)}%` }}
                    />
                  </span>
                )}
              </span>
              {job.open && (
                <button
                  type="button"
                  className={openClass}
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
              <p className={css({ m: 0, mt: "14px", pt: "12px", borderTop: "1px solid {colors.popover.divider}", fontSize: "13px", color: "muted" })}>
                Le pagine sono una stima sulla resa dichiarata delle cartucce HP 302. La linea tratteggiata è il {LOW_INK_PERCENT}%: lì
                ti avvisiamo.
              </p>
            </>
          ) : (
            <p className={css({ m: 0, fontSize: "13px", color: "muted" })}>
              {stale ? "I livelli dell'inchiostro tornano quando la stampante risponde." : "Leggo i livelli dell'inchiostro."}
            </p>
          )}
          <div className={css({ display: "flex", justifyContent: "space-between", mt: "12px" })}>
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
export const TRICOLOR = `linear-gradient(90deg, ${token.var("colors.ink.cyan")} 0 33.4%, ${token.var("colors.ink.magenta")} 33.4% 66.7%, ${token.var("colors.ink.yellow")} 66.7%)`;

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
          bg: "cartridge.bg",
          boxShadow: "inset 0 0 0 1.5px {colors.cartridge.line}",
        }),
        mini ? css({ w: "10px", h: "16px", borderRadius: "2px" }) : css({ w: "34px", h: "54px", borderRadius: "8px" }),
      )}
    >
      <i
        className={css({ position: "absolute", left: 0, right: 0, bottom: 0, display: "block" })}
        style={{ height: `${ink.level ?? 0}%`, background: ink.kind === "color" ? TRICOLOR : token.var("colors.cartridge.black") }}
      />
      <b
        className={css({ position: "absolute", left: 0, right: 0, borderTop: "1.5px dashed {colors.cartridge.mark}" })}
        style={{ bottom: `${LOW_INK_PERCENT}%` }}
      />
    </span>
  );
}

/**
 * Il pulsante: misura fissa, così quello che sta intorno non si muove quando
 * le parole cambiano; trasparente, quello che si vede è la faccia. Fuori
 * dall'editor è largo quanto basta alla pillola più lunga delle tavole
 * («Serve carta · relazione.pdf in pausa al foglio 2»,
 * cp/scrivania-cartafinita: 392 px); nell'editor resta a 360 px, così il nome
 * del file a finestra intera le sta a sinistra
 */
const pillButton = cva({
  base: {
    position: "relative",
    display: "block",
    h: "34px",
    w: "360px",
    p: 0,
    border: 0,
    bg: "transparent",
    color: "text",
    fontSize: "13.5px",
    whiteSpace: "nowrap",
    cursor: "pointer",
    outline: "none",
  },
  variants: {
    wide: { true: { w: "420px" }, false: {} },
  },
});

const detailRaw = css.raw({ color: "muted", minW: 0, flexShrink: 100, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
const detailClass = css(detailRaw);
/** Con il nome di un file: l'ellissi va sul nome, «in pausa al foglio 2» resta intero */
const detailWithFile = css(detailRaw, { display: "flex" });

/** La pillola che si vede (`.pill` delle tavole): almeno 300 px, al massimo il pulsante */
const faceClass = css({
  position: "absolute",
  top: 0,
  // Centrata con una trasformazione: la sua posizione non cambia con la larghezza
  left: "50%",
  transform: "translateX(-50%)",
  display: "flex",
  alignItems: "center",
  gap: "10px",
  h: "100%",
  w: "max-content",
  minW: "300px",
  maxW: "100%",
  px: "14px",
  borderRadius: "9px",
  bg: "pill.bg",
  border: "1px solid {colors.pill.border}",
  overflow: "hidden",
  // Sopra il puntatore, e aperta, ha lo sfondo del sopra
  "button:hover > &, button[aria-expanded=true] > &": { bg: "zone" },
  "button:focus-visible > &": { outline: "2px solid", outlineColor: "primary", outlineOffset: "2px" },
});

const panelClass = css({
  position: "absolute",
  // 7 px sotto la pillola, come la `.pop` delle tavole (in cima a 50 px)
  top: "calc(100% + 7px)",
  left: "50%",
  transform: "translateX(-50%)",
  w: "340px",
  p: "18px",
  bg: "popover.bg",
  color: "text",
  borderRadius: "card",
  boxShadow: "popover",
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
  bg: "popover.job",
});

/** La miniatura del documento che stampa (`.sheet` della tavola cp/scrivania-instampa) */
const sheetClass = css({
  display: "flex",
  flexDirection: "column",
  gap: "3px",
  flexShrink: 0,
  w: "30px",
  h: "40px",
  p: "7px 6px",
  bg: "paper",
  borderRadius: "sheet",
  boxShadow: "0 0 0 1px {colors.popover.sheetEdge}",
});

const sheetLine = css({ display: "block", h: "2px", bg: "popover.sheetLine", borderRadius: "1px" });

/** I collegamenti in fondo al riquadro (`.btn.g` delle tavole, senza margini) */
const linkRaw = css.raw({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  h: "38px",
  whiteSpace: "nowrap",
  p: 0,
  border: 0,
  bg: "transparent",
  color: "ctl.ghostText",
  fontSize: "14px",
  fontWeight: "semibold",
  cursor: "pointer",
  borderRadius: "button",
  // Sopra e premuto hanno un fondo, come `.btn.g` delle tavole Stati
  _hover: { textDecoration: "underline", bg: "ctl.ghostHover" },
  _active: { bg: "ctl.ghostActive" },
  _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "2px" },
});
const linkClass = css(linkRaw);
/** «Apri» sulla riga del lavoro: lo stesso collegamento, più basso e con un po' di margine */
const openClass = css(linkRaw, { h: "30px", px: "8px" });
