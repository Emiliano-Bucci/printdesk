// Scrivania (design/proposte-ux/cp/scrivania.html, scrivania-primouso.html,
// scrivania-trascina.html; catalogo docs/design/catalogo/scrivania.md): in
// alto la zona «Stampa un file» con accanto Fotocopia e Scansiona, sotto i
// Recenti (o, ad archivio vuoto, il riquadro del primo uso). Mentre si
// trascina un file la zona di rilascio copre la pagina. Se la stampante ha un
// problema, in cima c'è la fascia con il rimedio (un problema alla volta), e
// sotto quella della stampa da riprendere (cp/scrivania-ripresa.html).
import { useState, type ReactNode } from "react";
import { ChevronRight, Copy, ScanLine, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { css } from "../../styled-system/css";
import type { ArchiveEntry } from "../api";
import { AlertBand, LowInkBand } from "../components/Alerts";
import { Band } from "../components/Band";
import { MovedCard } from "../components/MovedCard";
import { MessageLine } from "../components/MessageLine";
import { Popover, Unfold } from "../components/Reveal";
import { blockingAlerts, describe, type Alert } from "../lib/describe";
import { documentTitle, isPrint, recentDetail, recentWhen } from "../lib/documents";
import { STALLED, UNREACHABLE } from "../lib/halt";
import { fileLabel } from "../lib/scan";
import type { ArchiveState } from "../lib/useArchive";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import { usePreview } from "../lib/usePreview";
import { useReprint, type OnReprint, type ReprintBusy } from "../lib/useReprint";
import type { StatusView } from "../lib/statusView";
import { buttonPrimaryRaw, buttonSecondaryRaw, sectionMainRaw, Spinner, textLink } from "../ui";
import { shownStatus } from "./Trouble";

/** Quanti documenti recenti: una fila */
const RECENT = 5;

interface Props {
  state: PrinterStatusState;
  /** Quello che dice il blocco di stato: la scheda corta segue la stessa parola */
  view: StatusView;
  archive: ArchiveState;
  /** Un file passa sopra la finestra: come si chiama (la zona di rilascio copre la pagina) */
  dragging: string | false;
  onPrint: () => void;
  /** Apre il foglio Fotocopia sopra la Scrivania */
  onCopy: () => void;
  onScan: () => void;
  onDocuments: () => void;
  /** Modifica di un recente: lo apre nell'editor; se non si legge, il motivo va sotto i recenti */
  onEdit: (id: string, openedBy: string) => Promise<void>;
  /** Ristampa così e Modifica e stampa di una stampa dei recenti: la stampa riaperta nell'editor (come in Documenti) */
  onReprint: OnReprint;
  /** Perché ora non si ristampa: una stampa in corso */
  reprintOff?: string;
  /** «Cosa fare» della scheda corta: porta dove c'è (Stampante, o Stampa con una stampa in corso) */
  onTrouble: () => void;
  /**
   * Una stampa non riuscita che si può riprendere: il file, quanto è uscito e
   * perché (`text`), e il pulsante che la riprende (`label`). `title` segue il
   * nome: «non è finita» la stampa, «non è finito» il foglio di prova
   */
  resumable?: { name: string; title: string; text: string; label: string } | null;
  /** Riprendi dal foglio N: l'editor, con la stampa che riparte da lì */
  onResume?: () => void;
  /** Perché ora non si riprende (una scansione in corso): lo dice la fascia */
  resumeOff?: string;
  /** Lascia stare: la stampa da riprendere se ne va */
  onDismissResume?: () => void;
}

/** I data-opener dei pulsanti che aprono l'editor: chiudendolo, Shell ci rimette il focus */
export const PRINT_TILE = "stampa-file";
export const RESUME_BUTTON = "riprendi";
/** Il data-opener della scheda Fotocopia: chiudendo il foglio, Shell ci rimette il focus */
export const COPY_TILE = "fotocopia";

/** Lo spazio fra i blocchi della pagina */
const DESK_GAP = 22;
/** La pagina: lo spazio della `.body` delle tavole (32 × 40, 22 fra i blocchi) e il testo a 15 px */
const deskMain = css(sectionMainRaw, { gap: "22px", fontSize: "15px", lineHeight: 1.4 });

/** Il titolo grande della tavola (`h1.t`): «Stampa un file», «Lascia qui …» */
const bigTitleRaw = css.raw({
  m: 0,
  fontSize: "30px",
  fontWeight: "bold",
  letterSpacing: "-0.02em",
  lineHeight: 1.1,
  fontVariationSettings: '"opsz" 72',
  color: "text",
});
const bigTitle = css(bigTitleRaw);

/** Il titolo di sezione (`h2.t`): «Recenti» */
const sectionHeading = css({ m: 0, fontSize: "18px", fontWeight: "demibold", letterSpacing: "-0.005em", lineHeight: 1.4 });

export function DeskScreen({
  state,
  view,
  archive,
  dragging,
  onPrint,
  onCopy,
  onScan,
  onDocuments,
  onEdit,
  onReprint,
  reprintOff,
  onTrouble,
  resumable,
  onResume,
  resumeOff,
  onDismissResume,
}: Props) {
  // Un problema alla volta, in una fascia in cima: la domanda del nuovo
  // indirizzo, se no il blocco (non risponde e non stampa seguono il blocco di
  // stato, view.silent; gli altri lo stato mostrato), se no l'inchiostro basso
  const shown = shownStatus(state);
  const described = shown ? describe(shown) : null;
  const block = view.silent ? (view.silent === "stalled" ? STALLED : UNREACHABLE) : described ? blockingAlerts(described)[0] : undefined;
  const lowInk = !block && described?.alerts.some((a) => a.id === "low-ink") ? described.inks : null;
  const moved = !!state.moved;

  return (
    <main aria-label="Scrivania" className={deskMain}>
      {/* Non risponde o non stampa: la fascia con Riprova ora e Cosa controllare, il resto è
          nella pagina Stampante. Le azioni restano cliccabili: il motivo lo dice la pagina dove si arriva */}
      <Unfold open={moved || !!block || !!lowInk} gap={DESK_GAP}>
        {moved ? (
          <MovedCard desk state={state} />
        ) : block ? (
          <AlertBand
            desk
            alert={block}
            state={state}
            text={blockText(block, view)}
            secondary={view.silent ? [{ label: "Cosa controllare", onClick: onTrouble }] : undefined}
            // Niente role="alert" per non risponde e non stampa: lo annuncia già la pillola (aria-live)
            announce={!view.silent}
          />
        ) : (
          lowInk && <LowInkBand desk inks={lowInk} />
        )}
      </Unfold>
      {/* La stampa da riprendere è del documento, non della stampante: la sua fascia sta con le altre, in cima */}
      <Unfold open={!!(resumable && onResume && onDismissResume)} gap={DESK_GAP}>
        {resumable && onResume && onDismissResume && (
          <Band
            tone="blu"
            roomy
            title={
              <>
                <bdi className={css({ overflowWrap: "anywhere" })}>{resumable.name}</bdi> {resumable.title}
              </>
            }
            text={resumeOff ? `${resumable.text} ${resumeOff}` : resumable.text}
            secondary={[{ label: "Lascia stare", onClick: onDismissResume, plain: true }]}
            primary={{ label: resumable.label, onClick: onResume, opener: RESUME_BUTTON, disabled: !!resumeOff }}
          />
        )}
      </Unfold>
      <div className={css({ display: "grid", gridTemplateColumns: "1.45fr 1fr", gap: "20px", flexShrink: 0 })}>
        <PrintZone onPrint={onPrint} />
        <div className={css({ display: "flex", flexDirection: "column", gap: "12px" })}>
          <ActionCard icon={Copy} title="Fotocopia" text="Dal vetro o dall'alimentatore" opener={COPY_TILE} onClick={onCopy} />
          <ActionCard icon={ScanLine} title="Scansiona" text="In PDF o JPG, anche più pagine" onClick={onScan} />
        </div>
      </div>
      <Recents archive={archive} onDocuments={onDocuments} onEdit={onEdit} onReprint={onReprint} reprintOff={reprintOff} />
      <DropCover name={dragging} />
    </main>
  );
}

/**
 * Il testo della fascia: con la carta finita durante la stampa di un file,
 * anche da dove riparte («Metti fogli A4 nel vassoio: la stampa di
 * relazione.pdf riparte da sola dal foglio 2.»); se no quello dell'avviso
 */
function blockText(alert: Alert, view: StatusView): ReactNode {
  if (alert.id !== "paper" || !view.paused) return undefined;
  return (
    <>
      {alert.action.replace(/\.$/, "")}: la stampa di <bdi className={css({ overflowWrap: "anywhere" })}>{view.paused.name}</bdi> riparte da sola dal foglio {view.paused.sheet}.
    </>
  );
}

/** Un foglio disegnato con le righe del testo: nella zona Stampa un file e in quella di rilascio */
function DrawnSheet({ lines, gap, className }: { lines: string[]; gap: number; className: string }) {
  return (
    <div className={className} aria-hidden="true">
      <div data-drawn className={css({ display: "flex", flexDirection: "column" })} style={{ gap }}>
        <span className={css({ display: "block", h: "9px", w: "48%", mb: "6px", borderRadius: "1px", bg: "desk.sheetHeading" })} />
        {lines.map((w, i) => (
          <span key={i} className={css({ display: "block", h: "4px", borderRadius: "1px", bg: "desk.sheetLine" })} style={{ width: w }} />
        ))}
      </div>
    </div>
  );
}

const drawnSheet = { position: "absolute", bg: "paper", borderRadius: "sheet", boxShadow: "deskSheet", flex: "none" } as const;

/**
 * La zona «Stampa un file»: due fogli disegnati, il titolo, come trascinare e
 * «Scegli un file ⌘O», che apre la scelta del file
 */
function PrintZone({ onPrint }: { onPrint: () => void }) {
  return (
    <div
      className={css({
        position: "relative",
        h: "236px",
        borderRadius: "12px",
        bg: "desk.drop",
        // Il tratteggio sta dentro il riquadro, come nella tavola: non sposta il contenuto
        outline: "1.5px dashed {colors.desk.dropLine}",
        outlineOffset: "-9px",
        display: "flex",
        alignItems: "center",
        gap: "28px",
        px: "30px",
        overflow: "hidden",
      })}
    >
      <div className={css({ position: "relative", w: "128px", h: "170px", flex: "none" })} aria-hidden="true">
        <div className={css(drawnSheet, { left: "18px", top: "-6px", w: "118px", h: "160px", transform: "rotate(5deg)" })} />
        <DrawnSheet
          lines={["100%", "92%", "96%", "70%", "100%", "88%", "94%"]}
          gap={7}
          className={css(drawnSheet, { left: 0, top: "6px", w: "118px", h: "160px", px: "14px", py: "16px", boxSizing: "border-box" })}
        />
      </div>
      <div>
        <h2 className={bigTitle}>Stampa un file</h2>
        <p className={css({ mt: "8px", mb: "18px", mx: 0, maxW: "30ch", color: "desk.dropText" })}>
          Trascina qui un PDF o una foto. Si apre l'anteprima, pronta da stampare.
        </p>
        <button
          type="button"
          data-opener={PRINT_TILE}
          onClick={onPrint}
          aria-keyshortcuts="Meta+O"
          className={css(buttonPrimaryRaw, { minH: "46px", h: "46px", px: "20px", fontSize: "15px", lineHeight: 1.4 })}
        >
          Scegli un file
          <kbd
            className={css({
              fontFamily: "inherit",
              fontSize: "11.5px",
              fontWeight: "semibold",
              lineHeight: 1.4,
              px: "6px",
              py: "1px",
              borderRadius: "5px",
              bg: "desk.kbd",
              color: "onPrimary",
            })}
          >
            ⌘O
          </kbd>
        </button>
      </div>
    </div>
  );
}

/** Una scheda azione (Fotocopia, Scansiona): icona nel quadrato argilla, titolo, sottotitolo e freccia */
function ActionCard({
  icon: Icon,
  title,
  text,
  opener,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  /** Chiudendo quello che apre, il focus torna qui (vedi COPY_TILE) */
  opener?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-opener={opener}
      onClick={onClick}
      className={css({
        flex: 1,
        display: "flex",
        alignItems: "center",
        gap: "16px",
        px: "20px",
        borderRadius: "12px",
        bg: "card",
        border: "1px solid {colors.divider}",
        color: "text",
        textAlign: "left",
        fontSize: "15px",
        lineHeight: 1.4,
        transition: "background {durations.ctl} {easings.ctl}, border-color {durations.ctl} {easings.ctl}",
        "&:hover": { bg: "ctl.secondaryHover", borderColor: "ctl.lineHover" },
        "&:active, &:active:hover": { bg: "ctl.secondaryActive", borderColor: "ctl.lineHover" },
      })}
    >
      <span
        aria-hidden="true"
        className={css({ w: "46px", h: "46px", flex: "none", borderRadius: "10px", bg: "desk.icon", color: "text", display: "grid", placeItems: "center" })}
      >
        <Icon size={22} strokeWidth={2} />
      </span>
      <span className={css({ flex: 1, minW: 0 })}>
        <b className={css({ display: "block", fontSize: "17px", fontWeight: "bold" })}>{title}</b>
        {/* Premuta, al buio il fondo si schiarisce: il sottotitolo prende il colore del testo */}
        <span className={css({ fontSize: "13px", color: "muted", "button:active &": { color: "text" } })}>{text}</span>
      </span>
      <ChevronRight size={18} strokeWidth={2} aria-hidden="true" className={css({ flex: "none", color: "desk.chevron" })} />
    </button>
  );
}

/** «Tutti i documenti»: piccolo come nella tavola, ma con il bersaglio grande quanto un dito */
const allDocumentsLink = css(textLink.raw(), {
  position: "relative",
  minH: "auto",
  fontSize: "13px",
  lineHeight: 1.4,
  _before: { content: '""', position: "absolute", inset: "-13px -4px" },
});

/**
 * I Recenti: fino a cinque scansioni e stampe insieme, dalla più recente. Un
 * recente è scelto (il primo, finché non se ne sceglie un altro con un clic o
 * col fuoco da tastiera): una stampa scelta mostra Ristampa così e Modifica e
 * stampa. Ad archivio vuoto, al posto dei recenti il riquadro del primo uso.
 */
function Recents({
  archive,
  onDocuments,
  onEdit,
  onReprint,
  reprintOff,
}: Pick<Props, "archive" | "onDocuments" | "onEdit" | "onReprint" | "reprintOff">) {
  const recent = archive.entries?.slice(0, RECENT) ?? [];
  const [chosen, setChosen] = useState<string | null>(null);
  const selected = chosen && recent.some((e) => e.id === chosen) ? chosen : recent[0]?.id;
  // Ristampa così e Modifica e stampa: una alla volta per tutti i recenti; se
  // la stampa non si rilegge, il motivo va nella riga sotto i recenti
  const { busy, reprint } = useReprint(onReprint, archive.report);
  const reprintBlocked = !!reprintOff || !!busy;
  // L'archivio non si è ancora letto: niente, per non far lampeggiare il primo uso
  if (!archive.entries) return archive.message ? <MessageLine error={archive.message} /> : null;
  const now = Date.now();

  return (
    <section aria-labelledby="recenti" className={css({ display: "flex", flexDirection: "column", gap: "8px", minH: 0, flexShrink: 0 })}>
      <div className={css({ display: "flex", alignItems: "baseline", justifyContent: "space-between" })}>
        <h2 id="recenti" className={sectionHeading}>
          Recenti
        </h2>
        {recent.length > 0 && (
          <button type="button" onClick={onDocuments} className={allDocumentsLink}>
            Tutti i documenti
          </button>
        )}
      </div>
      {recent.length > 0 ? (
        <ul className={css({ m: 0, mx: "-10px", p: 0, listStyle: "none", display: "flex", gap: "6px" })}>
          {recent.map((e) => {
            const props = { entry: e, now, selected: e.id === selected, onChoose: () => setChosen(e.id) };
            return isPrint(e) ? (
              <RecentPrint key={e.id} {...props} busy={busy?.id === e.id ? busy : null} off={reprintBlocked} reprintOff={reprintOff} onReprint={reprint} />
            ) : (
              <Recent key={e.id} {...props} onEdit={onEdit} />
            );
          })}
        </ul>
      ) : (
        <EmptyRecents />
      )}
      <Unfold open={!!archive.message} gap={8}>
        <MessageLine error={archive.message} />
      </Unfold>
    </section>
  );
}

/** Il riquadro del primo uso: due foglietti e cosa si ritroverà qui */
function EmptyRecents() {
  const tiny = css({
    w: "40px",
    h: "52px",
    px: "6px",
    py: "7px",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    gap: "3px",
    bg: "paper",
    borderRadius: "sheet",
    boxShadow: "deskSheetEdge",
    flex: "none",
  });
  const line = css({ display: "block", h: "2px", borderRadius: "1px", bg: "desk.sheetLine" });
  const heading = css({ display: "block", h: "3px", w: "60%", borderRadius: "1px", bg: "desk.sheetSmallHeading" });
  return (
    <div
      className={css({
        display: "flex",
        alignItems: "center",
        gap: "18px",
        px: "24px",
        py: "22px",
        borderRadius: "12px",
        border: "1px solid {colors.divider}",
        bg: "card",
      })}
    >
      <div className={css({ display: "flex" })} aria-hidden="true">
        <span className={tiny}>
          <span className={heading} />
          <span className={line} />
          <span className={line} />
          <span className={line} style={{ width: "70%" }} />
        </span>
        <span className={css({ ml: "-14px", mt: "8px", display: "flex" })}>
          <span className={tiny}>
            <span className={heading} />
            <span className={line} />
            <span className={line} />
            <span className={css({ display: "block", h: "7px", w: "40%", borderRadius: "1px", bg: "desk.sheetMark" })} />
            <span className={line} style={{ width: "70%" }} />
          </span>
        </span>
      </div>
      <div className={css({ flex: 1 })}>
        <b className={css({ display: "block", fontWeight: "bold" })}>Qui ritrovi quello che stampi e scansioni</b>
        <span className={css({ fontSize: "13px", color: "muted" })}>Le stampe si ristampano con un clic, uguali, anche se sposti il file originale.</span>
      </div>
    </div>
  );
}

/** Il data-opener di un recente: chiudendo l'editor il focus torna lì */
const recentOpener = (id: string) => `recente-${id}`;

/** I data-opener di Ristampa così e Modifica e stampa di una stampa nei recenti */
const reprintOpener = (id: string) => `recente-ristampa-${id}`;
const editPrintOpener = (id: string) => `recente-modifica-${id}`;

/** Il nome di un recente: il file copiato per una stampa ("relazione.pdf"), il file della scansione */
const recentName = (entry: ArchiveEntry) => (isPrint(entry) ? documentTitle(entry) : fileLabel(entry));

/** Un recente: 156 px con 10 di margine; scelto ha il fondo della scheda e l'anello del primario */
const recentItem = css({
  flex: "none",
  w: "156px",
  p: "10px",
  borderRadius: "10px",
  boxSizing: "border-box",
  "&[data-selected=true]": { bg: "card", boxShadow: "0 0 0 2px {colors.focusRing}" },
});

/** La scansione: tutta la scheda è il pulsante che la apre */
const recentButton = css({
  display: "block",
  w: "100%",
  p: 0,
  border: 0,
  bg: "transparent",
  color: "text",
  textAlign: "left",
  font: "inherit",
});

/** Anteprima, nome e due righe di un recente: uguali per scansioni e stampe */
function RecentBody({ entry, name, now }: { entry: ArchiveEntry; name: string; now: number }) {
  const preview = usePreview(entry.id);
  return (
    <>
      <span className={css({ h: "130px", display: "flex", alignItems: "flex-end", justifyContent: "center" })}>
        {/* Lo spazio del foglio c'è subito: l'anteprima arriva dopo e non sposta niente */}
        <span className={css({ h: "130px", aspectRatio: "210 / 297", bg: "paper", boxShadow: "deskSheet", borderRadius: "sheet", overflow: "hidden" })}>
          {preview && <img src={preview} alt="" className={css({ w: "100%", h: "100%", objectFit: "cover", display: "block" })} />}
        </span>
      </span>
      <span data-selectable className={css({ display: "block", mt: "12px", fontSize: "14px", fontWeight: "bold", truncate: true })} title={name}>
        {name}
      </span>
      <span className={css({ display: "block", fontSize: "13px", color: "muted", fontVariantNumeric: "tabular-nums", truncate: true })}>{recentDetail(entry)}</span>
      <span className={css({ display: "block", fontSize: "13px", color: "muted", truncate: true })}>{recentWhen(entry.createdAt, now)}</span>
    </>
  );
}

interface RecentProps {
  entry: ArchiveEntry;
  now: number;
  selected: boolean;
  /** Un clic o il fuoco da tastiera lo scelgono */
  onChoose: () => void;
}

/** Una scansione recente: anteprima, nome, pagine e quando. Un clic la apre nell'editor. */
function Recent({ entry, now, selected, onChoose, onEdit }: RecentProps & { onEdit: Props["onEdit"] }) {
  const opener = recentOpener(entry.id);
  const name = recentName(entry);
  return (
    <li className={recentItem} data-selected={selected} onFocus={onChoose}>
      <button type="button" data-opener={opener} onClick={() => void onEdit(entry.id, opener)} aria-label={`Modifica ${name}`} className={recentButton}>
        <RecentBody entry={entry} name={name} now={now} />
      </button>
    </li>
  );
}

/**
 * Ristampa così e Modifica e stampa sotto una stampa: si vedono sulla stampa
 * scelta, al passaggio del mouse e col fuoco su uno dei due. Finché non si
 * vedono non prendono i clic: un clic senza il mouse sopra (il primo su una
 * finestra non attiva) farebbe partire Ristampa così da un pulsante
 * invisibile. Da tastiera restano raggiungibili (niente visibility: hidden).
 */
const recentActions = css({
  display: "flex",
  gap: "6px",
  mt: "10px",
  opacity: 0,
  pointerEvents: "none",
  transition: "opacity {durations.ctl} {easings.ctl}",
  ".group:hover &, .group:focus-within &, .group[data-selected=true] &": { opacity: 1, pointerEvents: "auto" },
});
const smallButton = { minH: "30px", h: "30px", fontSize: "13px", lineHeight: 1.4 } as const;
const reprintButton = css(buttonPrimaryRaw, smallButton, { flex: 1, px: "10px", gap: "6px" });
const editPrintButton = css(buttonSecondaryRaw, smallButton, { w: "30px", px: 0, flex: "none" });

/**
 * Una stampa recente: la scheda non è un pulsante (un clic la sceglie). Sotto,
 * Ristampa così (parte da sola) e Modifica e stampa (l'editor con le sue
 * impostazioni), spenti durante una stampa e mentre si rilegge una stampa dei recenti.
 */
function RecentPrint({
  entry,
  now,
  selected,
  onChoose,
  busy,
  off,
  reprintOff,
  onReprint,
}: RecentProps & {
  /** Questa stampa si sta rileggendo: con quale comando */
  busy: ReprintBusy | null;
  off: boolean;
  reprintOff?: string;
  onReprint: (id: string, auto: boolean, openedBy: string) => Promise<void>;
}) {
  const name = recentName(entry);
  return (
    <li className={`group ${recentItem}`} data-selected={selected} onClick={onChoose} onFocus={onChoose}>
      <RecentBody entry={entry} name={name} now={now} />
      {/* tabIndex esplicito: senza, WebKit su Mac salta i pulsanti con Tab e
          i comandi (che si vedono con :focus-within) non si raggiungono da tastiera */}
      <span className={recentActions}>
        <button
          type="button"
          tabIndex={0}
          className={reprintButton}
          data-opener={reprintOpener(entry.id)}
          aria-label={`Ristampa così ${name}`}
          disabled={off}
          title={reprintOff}
          onClick={() => void onReprint(entry.id, true, reprintOpener(entry.id))}
        >
          {busy?.auto && <Spinner size={14} />}
          Ristampa così
        </button>
        <button
          type="button"
          tabIndex={0}
          className={editPrintButton}
          data-opener={editPrintOpener(entry.id)}
          aria-label={`Modifica e stampa ${name}`}
          disabled={off}
          title={reprintOff ?? "Modifica e stampa"}
          onClick={() => void onReprint(entry.id, false, editPrintOpener(entry.id))}
        >
          {busy && !busy.auto ? <Spinner size={14} /> : <SlidersHorizontal size={15} strokeWidth={2} aria-hidden="true" />}
        </button>
      </span>
    </li>
  );
}

/**
 * La zona di rilascio mentre si trascina un file: copre la pagina accanto
 * alla barra laterale e sotto la barra del titolo, a 16 px dai bordi. Lasciando
 * il file si apre l'editor (usePrintDraft), uscendo dalla finestra se ne va.
 */
function DropCover({ name }: { name: string | false }) {
  return (
    <Popover
      open={!!name}
      from="still"
      className={css({
        position: "fixed",
        top: "calc(token(sizes.titleBar) + 16px)",
        left: "calc(token(sizes.sidebar) + 16px)",
        right: "16px",
        bottom: "16px",
        zIndex: 5,
        borderRadius: "14px",
        border: "2.5px dashed {colors.focusRing}",
        bg: "desk.cover",
        display: "grid",
        placeItems: "center",
      })}
    >
      <div className={css({ textAlign: "center" })}>
        <div className={css({ display: "inline-flex" })}>
          <DrawnSheet
            lines={["100%", "92%", "96%", "70%", "100%", "88%", "94%", "60%", "100%"]}
            gap={10}
            className={css({ w: "96px", h: "128px", p: "12px", boxSizing: "border-box", bg: "paper", borderRadius: "sheet", boxShadow: "deskSheet", transform: "rotate(-4deg)" })}
          />
        </div>
        <p className={css(bigTitleRaw, { mt: "22px" })}>
          Lascia qui <bdi>{name}</bdi>
        </p>
        <p className={css({ mt: "6px", mb: 0, color: "muted" })}>Si apre con l'anteprima, pronta da stampare.</p>
      </div>
    </Popover>
  );
}
