// Scrivania (design/proposte-ux/cp/scrivania.html, scrivania-primouso.html,
// scrivania-trascina.html; catalogo docs/design/catalogo/scrivania.md): in
// alto la zona «Stampa un file» con accanto Fotocopia, Scansiona e Componi un
// foglio (componi/scrivania.html), sotto i Recenti a schede larghe
// (recenti/b.html; o, ad archivio vuoto, il riquadro del primo uso). Mentre si
// trascina un file la zona di rilascio copre la pagina. Se la stampante ha un
// problema, in cima c'è la fascia con il rimedio (un problema alla volta), e
// sotto quella della stampa da riprendere (cp/scrivania-ripresa.html).
import { useRef, useState, type ReactNode } from "react";
import { ChevronRight, Copy, Folder, PanelsTopLeft, ScanLine, SlidersHorizontal, Trash, type LucideIcon } from "lucide-react";
import { css } from "../../styled-system/css";
import type { ArchiveEntry } from "../api";
import { ActionMenu, type MenuAction } from "../components/ActionMenu";
import { AlertBand, LowInkBand } from "../components/Alerts";
import { Band } from "../components/Band";
import { bigTitleRaw, DrawnSheet, drawnSheet, DropCover } from "../components/DropCover";
import { MovedCard } from "../components/MovedCard";
import { MessageLine } from "../components/MessageLine";
import { PrinterStrip, type ChangeProps } from "../components/PrinterStrip";
import { Unfold } from "../components/Reveal";
import { TrashQuestion } from "../components/TrashQuestion";
import { blockingAlerts, describe, type Alert } from "../lib/describe";
import { documentTitle, isComposed, isPrint, isScan, recentDetail, recentWhen } from "../lib/documents";
import { STALLED, UNREACHABLE } from "../lib/halt";
import { fileLabel } from "../lib/scan";
import { revealEntry, type ArchiveState } from "../lib/useArchive";
import type { TrashState } from "../lib/useTrash";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import { usePreview } from "../lib/usePreview";
import { useReprint, type OnReprint } from "../lib/useReprint";
import type { StatusView } from "../lib/statusView";
import type { SavedPrinter } from "../lib/storage";
import { buttonPrimaryRaw, buttonSecondaryRaw, sectionMainRaw, Spinner, textLink } from "../ui";
import { shownStatus } from "./Trouble";

/** Quanti documenti recenti: due file da due */
const RECENT = 4;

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
  /** Un foglio nuovo da comporre */
  onCompose: () => void;
  onDocuments: () => void;
  /** Apri di una scansione o di un foglio composto: nell'editor o nella sua schermata; se non si legge, il motivo va sotto i recenti */
  onEdit: (id: string, openedBy: string) => Promise<void>;
  /** Ristampa così e Modifica e stampa di una stampa dei recenti: la stampa riaperta nell'editor (come in Documenti) */
  onReprint: OnReprint;
  /** Il Cestino, con il suo avviso (Shell) */
  trash: TrashState;
  /** Perché ora non si ristampa: una stampa in corso */
  reprintOff?: string;
  /** «Cosa fare» della scheda corta: porta dove c'è (Stampante, o Stampa con una stampa in corso) */
  onTrouble: () => void;
  /** La fascia della stampante in uso, con «Cambia» */
  change: ChangeProps;
  /** Quella in uso non risponde: cosa usare al suo posto, fra quelle viste in rete */
  suggested: SavedPrinter | null;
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
/** Il data-opener della scheda Componi un foglio */
export const COMPOSE_TILE = "componi-foglio";

/** Lo spazio fra i blocchi della pagina */
const DESK_GAP = 16;
/** La pagina: lo spazio della `.body` delle tavole (24 × 40, 16 fra i blocchi) e il testo a 15 px */
const deskMain = css(sectionMainRaw, { pt: "24px", gap: "16px", fontSize: "15px", lineHeight: 1.4 });

const bigTitle = css(bigTitleRaw);

/** Il titolo di sezione (`h2.t`): «Recenti» */
const sectionHeading = css({ outline: "none", m: 0, fontSize: "18px", fontWeight: "demibold", letterSpacing: "-0.005em", lineHeight: 1.4 });

export function DeskScreen({
  state,
  view,
  archive,
  dragging,
  onPrint,
  onCopy,
  onScan,
  onCompose,
  onDocuments,
  onEdit,
  onReprint,
  reprintOff,
  trash,
  onTrouble,
  change,
  suggested,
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
  // Un'altra da usare: la dice la fascia, al posto dell'avviso
  const instead = moved ? null : suggested;
  // Chiuso l'elenco il fuoco torna a «Cambia»: finché è lì la fascia non se ne va
  const [inStrip, setInStrip] = useState(false);

  return (
    <main aria-label="Scrivania" className={deskMain}>
      {/* Non risponde o non stampa: la fascia con Riprova ora e Cosa controllare, il resto è
          nella pagina Stampante. Le azioni restano cliccabili: il motivo lo dice la pagina dove si arriva */}
      <Unfold open={moved || (!!block && !instead) || !!lowInk} gap={DESK_GAP}>
        {moved ? (
          <MovedCard desk state={state} />
        ) : block && !instead ? (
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
      {/* Se non risponde lo dice l'avviso qui sopra; con l'elenco aperto, o il fuoco su «Cambia», la fascia resta */}
      <Unfold open={!!instead || !view.silent || change.open || inStrip} gap={DESK_GAP}>
        <PrinterStrip {...change} onFocusWithin={setInStrip} suggested={instead} inks={view.inks} stale={view.stale} />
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
        <div className={css({ display: "flex", flexDirection: "column", gap: "10px" })}>
          <ActionCard icon={Copy} title="Fotocopia" text="Dal vetro o dall'alimentatore" opener={COPY_TILE} onClick={onCopy} />
          <ActionCard icon={ScanLine} title="Scansiona" text="In PDF o JPG, anche più pagine" onClick={onScan} />
          <ActionCard icon={PanelsTopLeft} title="Componi un foglio" text="Foto, PDF e scansioni insieme" opener={COMPOSE_TILE} onClick={onCompose} />
        </div>
      </div>
      <Recents archive={archive} onDocuments={onDocuments} onEdit={onEdit} onReprint={onReprint} reprintOff={reprintOff} trash={trash} />
      <DropCover name={dragging} text="Si apre con l'anteprima, pronta da stampare." />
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


/**
 * La zona «Stampa un file»: due fogli disegnati, il titolo, come trascinare e
 * «Scegli un file ⌘O», che apre la scelta del file
 */
function PrintZone({ onPrint }: { onPrint: () => void }) {
  return (
    <div
      className={css({
        position: "relative",
        h: "212px",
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

/** Una scheda azione (Fotocopia, Scansiona, Componi un foglio): icona nel quadrato argilla, titolo, sottotitolo e freccia */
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
        gap: "14px",
        px: "18px",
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
        className={css({ w: "42px", h: "42px", flex: "none", borderRadius: "10px", bg: "desk.icon", color: "text", display: "grid", placeItems: "center" })}
      >
        <Icon size={22} strokeWidth={2} />
      </span>
      <span className={css({ flex: 1, minW: 0 })}>
        <b className={css({ display: "block", fontSize: "16px", fontWeight: "bold" })}>{title}</b>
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
 * I Recenti: gli ultimi quattro documenti, dal più recente, due per riga. Una
 * stampa ha Ristampa così e Modifica e stampa, il resto si apre. Ad archivio
 * vuoto, al posto dei recenti il riquadro del primo uso.
 */
function Recents({
  archive,
  onDocuments,
  onEdit,
  onReprint,
  reprintOff,
  trash,
}: Pick<Props, "archive" | "onDocuments" | "onEdit" | "onReprint" | "reprintOff" | "trash">) {
  const recent = archive.entries?.slice(0, RECENT) ?? [];
  // Ristampa così e Modifica e stampa: una alla volta per tutti i recenti; se
  // la stampa non si rilegge, il motivo va nella riga sotto i recenti
  const { busy, reprint } = useReprint(onReprint, archive.report);
  const reprintBlocked = !!reprintOff || !!busy;
  const editOff = reprintOff ?? (busy ? "Sto rileggendo un'altra stampa" : undefined);
  const allDocuments = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // L'archivio non si è ancora letto: niente, per non far lampeggiare il primo uso
  if (!archive.entries) return archive.message ? <MessageLine error={archive.message} /> : null;
  const now = Date.now();

  return (
    <section aria-labelledby="recenti" className={css({ display: "flex", flexDirection: "column", gap: "8px", minH: 0, flexShrink: 0 })}>
      <div className={css({ display: "flex", alignItems: "baseline", justifyContent: "space-between" })}>
        <h2 ref={heading} id="recenti" tabIndex={-1} className={sectionHeading}>
          Recenti
        </h2>
        {recent.length > 0 && (
          <button ref={allDocuments} type="button" onClick={onDocuments} className={allDocumentsLink}>
            Tutti i documenti
          </button>
        )}
      </div>
      {recent.length > 0 ? (
        <ul className={css({ m: 0, p: 0, listStyle: "none", display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "12px" })}>
          {recent.map((e) => (
            <Recent
              key={e.id}
              entry={e}
              now={now}
              edit={isPrint(e) ? { off: reprintBlocked, why: editOff, run: () => void reprint(e.id, false, moreOpener(e.id)) } : undefined}
              opening={busy?.id === e.id && !busy.auto}
              trashOff={trash.off(e.id)}
              onReveal={() => void revealEntry(e.id).then(archive.report)}
              onTrash={() => {
                trash.move({ id: e.id, name: recentName(e) });
                // La scheda se ne va con il suo pulsante, e con l'ultima anche «Tutti i documenti»
                (recent.length > 1 ? allDocuments : heading).current?.focus({ preventScroll: true });
              }}
            >
              {isPrint(e) ? (
                <PrintAction entry={e} busy={busy?.id === e.id && busy.auto} off={reprintBlocked} reprintOff={reprintOff} onReprint={reprint} />
              ) : (
                <OpenAction entry={e} onOpen={onEdit} />
              )}
            </Recent>
          ))}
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

/** I data-opener di Ristampa così e dei tre puntini, da cui parte Modifica e stampa */
const reprintOpener = (id: string) => `recente-ristampa-${id}`;
const moreOpener = (id: string) => `recente-azioni-${id}`;

/** Il nome di un recente: il file copiato per una stampa ("relazione.pdf"), il file della scansione, il nome di un foglio composto */
const recentName = (entry: ArchiveEntry) => (isScan(entry) ? fileLabel(entry) : documentTitle(entry));

/** Un recente (`.rc` della tavola): la miniatura a sinistra, sul fondo argilla, e accanto nome, dettaglio e pulsanti */
const recentCard = css({
  position: "relative",
  display: "flex",
  h: "136px",
  boxSizing: "border-box",
  borderRadius: "12px",
  bg: "card",
  border: "1px solid {colors.divider}",
  transition: "border-color {durations.ctl} {easings.ctl}, box-shadow {durations.ctl} {easings.ctl}",
  "&:hover, &:focus-within": { borderColor: "focusRing", boxShadow: "0 0 0 1px {colors.focusRing}" },
});
/** Il posto della miniatura: un foglio A4 ci sta alto 107 px, una foto orizzontale larga 92 */
const recentPreview = css({ w: "116px", flex: "none", bg: "desk.preview", display: "grid", placeItems: "center", borderLeftRadius: "11px" });
const recentSheet = css({ display: "block", bg: "paper", boxShadow: "deskSheet", borderRadius: "sheet", maxW: "92px", maxH: "107px" });

function Recent({
  entry,
  now,
  edit,
  opening,
  trashOff,
  onReveal,
  onTrash,
  children,
}: {
  entry: ArchiveEntry;
  now: number;
  /** Modifica e stampa, solo per le stampe */
  edit?: { off: boolean; why?: string; run: () => void };
  /** Si sta rileggendo per Modifica e stampa */
  opening: boolean;
  /** Perché non si elimina */
  trashOff?: string;
  onReveal: () => void;
  onTrash: () => void;
  /** Il pulsante principale */
  children: ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  const askedFrom = useRef<HTMLButtonElement>(null);
  const actions: MenuAction[] = [
    ...(edit ? [{ icon: SlidersHorizontal, label: "Modifica e stampa", disabled: edit.off, why: edit.why, run: edit.run }] : []),
    { icon: Folder, label: "Mostra nel Finder", run: onReveal },
    {
      icon: Trash,
      label: "Elimina",
      danger: true,
      disabled: !!trashOff,
      why: trashOff,
      group: true,
      run: (button) => {
        askedFrom.current = button;
        setAsking(true);
      },
    },
  ];
  const preview = usePreview(entry.id);
  const name = recentName(entry);
  return (
    <li className={`group ${recentCard}`}>
      <span className={recentPreview}>
        {/* Finché l'anteprima non c'è si vede un foglio bianco */}
        {preview ? <img src={preview} alt="" className={recentSheet} /> : <span className={recentSheet} style={{ height: 107, aspectRatio: "210 / 297" }} />}
      </span>
      <div className={css({ flex: 1, minW: 0, display: "flex", flexDirection: "column", pt: "14px", pr: "14px", pb: "12px", pl: "16px" })}>
        <b data-selectable title={name} className={css({ fontSize: "15px", fontWeight: "demibold", lineHeight: 1.3, overflowWrap: "anywhere", lineClamp: 2, mb: "2px" })}>
          {name}
        </b>
        <span className={css({ fontSize: "13px", color: "muted", fontVariantNumeric: "tabular-nums", truncate: true })}>
          {recentDetail(entry)} · {recentWhen(entry.createdAt, now)}
        </span>
        <div className={css({ mt: "auto", display: "flex", gap: "6px" })}>
          {children}
          <ActionMenu label={`Azioni per ${name}`} actions={actions} className={moreButton} opener={moreOpener(entry.id)} busy={opening} />
        </div>
      </div>
      <TrashQuestion
        name={asking ? name : null}
        it={isComposed(entry) ? "lo" : "la"}
        onCancel={() => {
          setAsking(false);
          askedFrom.current?.focus({ preventScroll: true });
        }}
        onConfirm={() => {
          setAsking(false);
          onTrash();
        }}
        className={css({ right: "14px", bottom: "12px", zIndex: 5 })}
      />
    </li>
  );
}

const smallButton = { minH: "32px", h: "32px", fontSize: "13px", lineHeight: 1.4, px: "12px" } as const;
/** Il pulsante principale di un recente: pieno sulla scheda sotto il mouse o col fuoco */
const recentMain = css(buttonSecondaryRaw, smallButton, {
  gap: "6px",
  // Riempiendosi cambia anche il colore del testo
  transition: "background {durations.ctl} {easings.ctl}, box-shadow {durations.ctl} {easings.ctl}, color {durations.ctl} {easings.ctl}",
  "&:enabled:is(.group:hover *, .group:focus-within *)": { bg: "primary", color: "onPrimary", boxShadow: "none" },
  "&:hover:enabled:is(.group:hover *)": { bg: "primaryHover" },
  "&:active:hover:enabled:is(.group:hover *)": { bg: "ctl.primaryActive" },
});
// Sopra il clic di tutta la scheda (OpenAction)
const moreButton = css(buttonSecondaryRaw, smallButton, { position: "relative", w: "32px", px: 0, flex: "none", ml: "auto" });

/** Una scansione o un foglio composto: si apre anche con un clic sul resto della scheda */
function OpenAction({ entry, onOpen }: { entry: ArchiveEntry; onOpen: Props["onEdit"] }) {
  const opener = recentOpener(entry.id);
  return (
    <button
      type="button"
      tabIndex={0}
      className={`${recentMain} ${css({ _before: { content: '""', position: "absolute", inset: 0 } })}`}
      data-opener={opener}
      aria-label={`Apri ${recentName(entry)}`}
      // Copre anche il nome, che può essere tagliato
      title={recentName(entry)}
      onClick={() => void onOpen(entry.id, opener)}
    >
      Apri
    </button>
  );
}

/**
 * Ristampa così, che parte da sola: spento durante una stampa e mentre si
 * rilegge una stampa dei recenti. Un clic sul resto della scheda non fa
 * niente: stamperebbe.
 */
function PrintAction({
  entry,
  busy,
  off,
  reprintOff,
  onReprint,
}: {
  entry: ArchiveEntry;
  /** Questa stampa si sta rileggendo */
  busy: boolean;
  off: boolean;
  reprintOff?: string;
  onReprint: (id: string, auto: boolean, openedBy: string) => Promise<void>;
}) {
  return (
    // tabIndex esplicito: senza, WebKit su Mac salta i pulsanti con Tab
    <button
      type="button"
      tabIndex={0}
      className={recentMain}
      data-opener={reprintOpener(entry.id)}
      aria-label={`Ristampa così ${recentName(entry)}`}
      disabled={off}
      title={reprintOff}
      onClick={() => void onReprint(entry.id, true, reprintOpener(entry.id))}
    >
      {busy && <Spinner size={14} />}
      Ristampa così
    </button>
  );
}
