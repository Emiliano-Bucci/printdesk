// Scrivania (design/proposte-ux/b1-scrivania.html): i tre riquadri, i
// documenti recenti e la striscia per trascinare un file. Se la stampante ha un
// problema, sopra i riquadri c'è cosa fare.
import { ArrowRight, Copy, FileUp, Printer, ScanLine, type LucideIcon } from "lucide-react";
import { css } from "../../styled-system/css";
import { token } from "../../styled-system/tokens";
import type { ArchiveEntry } from "../api";
import { AlertList } from "../components/Alerts";
import { MovedCard } from "../components/MovedCard";
import { MessageLine } from "../components/MessageLine";
import { formatContact } from "../lib/describe";
import { isScan } from "../lib/documents";
import { STALLED, UNREACHABLE } from "../lib/halt";
import { fileLabel, formatWhen } from "../lib/scan";
import type { ArchiveState } from "../lib/useArchive";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import { usePreview } from "../lib/usePreview";
import type { StatusView } from "../lib/statusView";
import { accent, buttonSoft, card, h2, label, sectionMain, textLink } from "../ui";
import { AlertTrouble, hasAlerts, lowInkAlerts, RetryButton } from "./Trouble";

/** Quanti documenti recenti: una riga */
const RECENT = 4;

interface Props {
  state: PrinterStatusState;
  /** Quello che dice il blocco di stato: la scheda corta segue la stessa parola */
  view: StatusView;
  archive: ArchiveState;
  /** Un file passa sopra la finestra: la striscia in fondo si accende */
  dragging: boolean;
  onPrint: () => void;
  /** Apre il foglio Fotocopia sopra la Scrivania */
  onCopy: () => void;
  onScan: () => void;
  onDocuments: () => void;
  /** Modifica di un recente: lo apre nell'editor; se non si legge, il motivo va sotto i recenti */
  onEdit: (id: string, openedBy: string) => Promise<void>;
  /** «Cosa fare» della scheda corta: porta dove c'è (Stampante, o Stampa con una stampa in corso) */
  onTrouble: () => void;
  /** Una stampa non riuscita che si può riprendere: il file e quanto è uscito */
  resumable?: { name: string; outcome: string } | null;
  /** Torna all'editor, dove c'è «Riprendi» */
  onResume?: () => void;
}

/** I data-opener dei pulsanti che aprono l'editor: chiudendolo, Shell ci rimette il focus */
export const PRINT_TILE = "stampa-file";
export const RESUME_BUTTON = "riprendi";
/** Il data-opener del riquadro Fotocopia: chiudendo il foglio, Shell ci rimette il focus */
export const COPY_TILE = "fotocopia";

export function DeskScreen({ state, view, archive, dragging, onPrint, onCopy, onScan, onDocuments, onEdit, onTrouble, resumable, onResume }: Props) {
  // La scheda corta segue il blocco (view.silent); la scheda degli avvisi lo stato mostrato
  const alerting = !view.silent && hasAlerts(state);
  const trouble = !!view.silent || alerting;
  // L'inchiostro basso non ferma niente: sotto i riquadri. Con un problema è già nell'elenco degli avvisi
  const lowInk = trouble ? [] : lowInkAlerts(state);
  // Solo le scansioni: le stampe nei recenti arrivano con Ristampa così e Modifica
  const recent = archive.entries?.filter(isScan).slice(0, RECENT) ?? [];

  return (
    <main className={sectionMain}>
      {/* Non risponde o non stampa: una scheda corta, il resto è nella pagina Stampante.
          I riquadri restano cliccabili: il motivo lo dice la pagina dove si arriva */}
      {view.silent ? (
        <Silent kind={view.silent} state={state} onTrouble={onTrouble} />
      ) : alerting ? (
        <AlertTrouble state={state} />
      ) : (
        <h2 className={h2}>
          Cosa facciamo <span className={accent}>oggi?</span>
        </h2>
      )}
      <div className={css({ display: "grid", gridTemplateColumns: "1.25fr 1fr 1fr", gap: "14px", mt: "4px" })}>
        <Tile icon={Printer} title="Stampa un file" text="PDF o foto, anche trascinati qui" shortcut="⌘O" primary opener={PRINT_TILE} onClick={onPrint} />
        <Tile icon={Copy} title="Fotocopia" text="Copie dal vetro o dall'alimentatore" opener={COPY_TILE} onClick={onCopy} />
        <Tile icon={ScanLine} title="Scansiona" text="In PDF, anche più pagine" onClick={onScan} />
      </div>
      {resumable && onResume && <ResumeCard {...resumable} onResume={onResume} />}
      {lowInk.length > 0 && <AlertList alerts={lowInk} />}

      {recent.length > 0 && (
        <section aria-labelledby="recenti" className={css({ display: "flex", flexDirection: "column", gap: "12px", mt: "8px" })}>
          <div className={css({ display: "flex", alignItems: "center", justifyContent: "space-between" })}>
            <h3 id="recenti" className={label}>
              Recenti
            </h3>
            <button type="button" onClick={onDocuments} className={textLink()}>
              Tutti i documenti
              <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
          <ul className={css({ m: 0, p: 0, listStyle: "none", display: "grid", gridTemplateColumns: `repeat(${RECENT}, minmax(0, 1fr))`, gap: "14px" })}>
            {recent.map((e) => (
              <Recent key={e.id} entry={e} onEdit={onEdit} />
            ))}
          </ul>
          {archive.message && <MessageLine error={archive.message} />}
        </section>
      )}

      <div
        className={css({
          mt: "auto",
          flexShrink: 0,
          minH: "52px",
          borderRadius: "16px",
          border: "2px dashed",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: "10px",
          fontSize: "14px",
          transition: "background .15s, border-color .15s",
        })}
        style={{
          background: dragging ? token.var("colors.soft") : undefined,
          borderColor: token.var(dragging ? "colors.primary" : "colors.fieldBorder"),
          color: token.var(dragging ? "colors.primary" : "colors.muted"),
        }}
      >
        <FileUp size={18} strokeWidth={2} aria-hidden="true" />
        {dragging ? "Lascia qui il file: si apre pronto da stampare" : "Trascina qui un PDF o una foto: si apre pronto da stampare"}
      </div>
    </main>
  );
}

function Tile({
  icon: Icon,
  title,
  text,
  shortcut,
  primary,
  opener,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  /** La scorciatoia da tastiera, in alto a destra */
  shortcut?: string;
  primary?: boolean;
  /** Apre l'editor: chiudendolo, il focus torna qui (vedi PRINT_TILE) */
  opener?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-opener={opener}
      onClick={onClick}
      aria-keyshortcuts={shortcut ? "Meta+O" : undefined}
      className={css({
        border: 0,
        borderRadius: "tile",
        p: "20px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        alignItems: "flex-start",
        gap: "14px",
        textAlign: "left",
        minH: "150px",
        bg: primary ? "primary" : "card",
        color: primary ? "onPrimary" : "text",
        position: "relative",
        transition: "transform .2s, box-shadow .2s",
        _hover: { transform: "translateY(-2px)", boxShadow: "tileHover" },
        _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "2px" },
      })}
    >
      <i
        className={css({ w: "46px", h: "46px", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center" })}
        style={{ background: token.var(primary ? "colors.onPrimary.tint" : "colors.zone"), color: primary ? token.var("colors.onPrimary") : token.var("colors.primary") }}
      >
        <Icon size={22} strokeWidth={2} aria-hidden="true" />
      </i>
      {shortcut && (
        <kbd
          aria-hidden="true"
          className={css({
            position: "absolute",
            top: "18px",
            right: "18px",
            fontFamily: "inherit",
            fontSize: "12px",
            fontWeight: "semibold",
            borderRadius: "8px",
            px: "7px",
            py: "3px",
          })}
          style={{
            background: token.var(primary ? "colors.onPrimary.badge" : "colors.zone"),
            color: token.var(primary ? "colors.onPrimary.muted" : "colors.muted"),
          }}
        >
          {shortcut}
        </kbd>
      )}
      <span>
        <strong className={css({ display: "block", fontSize: "21px", fontWeight: "semibold" })}>{title}</strong>
        <span className={css({ fontSize: "14px" })} style={{ color: token.var(primary ? "colors.onPrimary.muted" : "colors.muted") }}>
          {text}
        </span>
      </span>
    </button>
  );
}

/** Il data-opener di un recente: chiudendo l'editor il focus torna lì */
const recentOpener = (id: string) => `recente-${id}`;

/** Un documento recente: anteprima, nome e quando. Un clic lo apre nell'editor. */
function Recent({ entry, onEdit }: { entry: ArchiveEntry; onEdit: Props["onEdit"] }) {
  const preview = usePreview(entry.id);
  const opener = recentOpener(entry.id);
  const name = fileLabel(entry);
  const pages = entry.pages === 1 ? "1 pagina" : `${entry.pages} pagine`;
  return (
    <li>
      <button
        type="button"
        data-opener={opener}
        onClick={() => void onEdit(entry.id, opener)}
        aria-label={`Modifica ${name}`}
        className={css({
          w: "100%",
          border: 0,
          bg: "card",
          borderRadius: "18px",
          p: "12px",
          display: "flex",
          flexDirection: "column",
          gap: "10px",
          textAlign: "left",
          color: "text",
          transition: "transform .2s, box-shadow .2s",
          _hover: { transform: "translateY(-2px)", boxShadow: "tileHover" },
          _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "2px" },
        })}
      >
        <span
          className={css({
            h: "118px",
            w: "100%",
            bg: "zone",
            borderRadius: "12px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
          })}
        >
          {/* Lo spazio del foglio c'è subito: l'anteprima arriva dopo e non sposta niente */}
          <span className={css({ h: "92px", aspectRatio: "210 / 297", bg: "paper", boxShadow: "paperEdge", borderRadius: "3px", overflow: "hidden" })}>
            {preview && <img src={preview} alt="" className={css({ w: "100%", h: "100%", objectFit: "cover", display: "block" })} />}
          </span>
        </span>
        <span className={css({ display: "flex", flexDirection: "column", gap: "2px", minW: 0, w: "100%" })}>
          <span data-selectable className={css({ fontSize: "14px", fontWeight: "semibold", truncate: true })} title={name}>
            {name}
          </span>
          <span className={css({ fontSize: "12px", color: "muted", truncate: true })}>
            Scansione · {pages} · {formatWhen(entry.createdAt)}
          </span>
        </span>
      </button>
    </li>
  );
}

/**
 * Una stampa si è fermata e l'editor è stato chiuso: la ripresa resta, e si
 * ritrova da qui. Scegliere un altro file la lascia andare.
 */
function ResumeCard({ name, outcome, onResume }: { name: string; outcome: string; onResume: () => void }) {
  return (
    <section className={card} aria-labelledby="da-riprendere">
      <h3 id="da-riprendere" className={css({ m: 0, fontSize: "16px", fontWeight: "semibold" })}>
        La stampa di <bdi>{name}</bdi> non è finita
      </h3>
      <p className={css({ m: 0, fontSize: "14px", color: "muted", lineHeight: 1.45 })}>{outcome} Puoi riprendere da dove si è fermata.</p>
      <div>
        <button type="button" className={buttonSoft} data-opener={RESUME_BUTTON} onClick={onResume}>
          Torna alla stampa
          <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}

/** La stampante non risponde, o risponde ma non stampa: lo dice a parole, Riprova e Cosa fare. */
function Silent({ kind, state, onTrouble }: { kind: "unreachable" | "stalled"; state: PrinterStatusState; onTrouble: () => void }) {
  const stalled = kind === "stalled";
  // Gli stessi titoli della pagina Stampante e della stampa in pausa
  const heading = stalled ? STALLED.title : UNREACHABLE.title;
  // Con lo stato che risponde (è la pagina in stampa a non avere risposta)
  // l'ultimo contatto è adesso: dirlo contraddirebbe il titolo
  const text = stalled
    ? "È accesa e lo scanner risponde, ma la stampa non parte."
    : state.status
      ? UNREACHABLE.action
      : state.lastGood
        ? `Ultimo contatto ${formatContact(state.lastGood.checkedAt)}. Forse è spenta o fuori dal Wi‑Fi.`
        : "Forse è spenta o fuori dal Wi‑Fi.";
  // Niente role="alert": lo annuncia già la parola del blocco di stato (aria-live)
  return (
    <>
      <MovedCard state={state} />
      <section className={card} aria-labelledby="scheda-corta">
        <h2 id="scheda-corta" className={css({ m: 0, fontSize: "22px", fontWeight: "semibold", letterSpacing: "title" })}>
          {heading}
        </h2>
        <p className={css({ m: 0, fontSize: "14px", color: "muted", lineHeight: 1.45 })}>{text}</p>
        <div className={css({ display: "flex", gap: "10px", flexWrap: "wrap" })}>
          <RetryButton state={state} />
          <button type="button" className={buttonSoft} onClick={onTrouble}>
            Cosa fare
            <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </section>
    </>
  );
}
