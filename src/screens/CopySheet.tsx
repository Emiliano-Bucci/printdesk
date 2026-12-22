// Il foglio Fotocopia sopra la Scrivania (tavole cp/fotocopia*.html, catalogo
// docs/design/catalogo/fotocopia.md): a sinistra il disegno di dove mettere il
// foglio (il vetro o l'alimentatore) con il suo testo, a destra le righe Da
// dove, Copie, Colore e "Prima fammela vedere", in fondo Annulla e "Fai N
// copie". Ogni apertura riparte da vetro, 1 copia, bianco e nero; si ricorda
// solo l'interruttore (lib/storage.ts). Finché è aperto il focus resta dentro;
// Chiudi ed Esc lo chiudono (chi lo apre rimette il focus sul riquadro).
//
// Con l'alimentatore, sopra i pulsanti, la riga del suo stato: ambra o rossa
// quando la copia non può partire, e allora "Fai N copie" è spento.
//
// La copia (lib/useCopy.ts) si segue qui: i passi Scansione e Stampa con il
// loro avanzamento e "Annulla la copia"; un avviso che ferma la stampa mostra
// la vista dell'editor (RunPaused); alla fine quante copie sono uscite. Il
// foglio si può chiudere durante la copia: lei continua, nella pillola.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, CircleAlert, Copy, Info, Minus, Plus, TriangleAlert, X } from "lucide-react";
import { css } from "../../styled-system/css";
import type { AdfKind, ScanSource } from "../api";
import { DialogBox, Unfold, useDialogLeaving } from "../components/Reveal";
import { Segmented } from "../components/Segmented";
import { haltFor } from "../lib/halt";
import { MAX_COPIES } from "../lib/printOptions";
import { isRunning, type RunState } from "../lib/printRun";
import { feederHint, inputFor, progressText } from "../lib/scan";
import { loadCopyPreview, saveCopyPreview } from "../lib/storage";
import type { CopyState } from "../lib/useCopy";
import { useFeederStatus } from "../lib/useFeederStatus";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import type { PrintRun } from "../lib/usePrintRun";
import type { ScannerState } from "../lib/useScanner";
import { plural } from "../lib/words";
import { buttonDangerRaw, buttonPrimaryRaw, buttonSecondaryRaw, switchKnob, switchTrack, titleRaw } from "../ui";
import { RunPaused } from "./editor/RunPaused";
import { outcomeText } from "./editor/RunResult";

interface Props {
  scanner: ScannerState;
  copy: CopyState;
  /** Il giro di stampa dell'app: quello della copia, o un'altra stampa in corso */
  run: PrintRun;
  /** Lo stato della stampante, per gli avvisi che fermano la stampa della copia */
  state: PrinterStatusState;
  /** Chiude il foglio; durante la copia lei continua */
  onClose: () => void;
  /** "Un'altra copia": a copia finita si torna alle scelte */
  onAnother: () => void;
}

/** Quello che prende il focus con Tab dentro il foglio */
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Il tono della riga sopra i pulsanti: ambra un avviso, rosso un blocco, null neutra */
type Tone = "ambra" | "rosso" | null;

/** La riga sopra i pulsanti: un errore, o perché ora la copia non parte */
interface Note {
  text: string;
  tone: Tone;
}

/** Il tono di ogni stato dell'alimentatore: con un tono la copia non parte */
const FEEDER_TONE: Record<AdfKind, Tone> = {
  loaded: null,
  empty: "ambra",
  processing: "ambra",
  jam: "rosso",
  mispick: "ambra",
  multipick: "ambra",
  "hatch-open": "rosso",
  other: null,
};

/** Cosa mostra il foglio a destra */
type Step =
  | { kind: "choices"; note: Note | null }
  | { kind: "scanning" }
  | { kind: "printing" }
  | { kind: "finished"; copies: number };

/** Dove è arrivata la copia: l'esito di useCopy e, partita la stampa, il giro di stampa */
function stepOf(copy: CopyState, run: RunState | null): Step {
  if (copy.busy) return { kind: "scanning" };
  const { outcome } = copy;
  if (outcome?.kind === "printed") {
    // Partita la stampa, prima che il giro dica a che punto è: già in stampa
    if (!run || isRunning(run)) return { kind: "printing" };
    if (run.phase === "done") return { kind: "finished", copies: run.copies };
    const canceled = run.phase === "canceled";
    const what = canceled ? "Copia annullata." : (run.error ?? "La stampa della copia non è riuscita.");
    return { kind: "choices", note: { text: `${what} ${outcomeText(run)}`, tone: canceled ? null : "rosso" } };
  }
  if (outcome?.kind === "error") return { kind: "choices", note: { text: outcome.text, tone: "rosso" } };
  // Un'altra stampa in corso: la stampante ne fa una alla volta
  if (isRunning(run)) return { kind: "choices", note: { text: "Non durante una stampa: la copia può partire quando ha finito.", tone: "ambra" } };
  return { kind: "choices", note: null };
}

export function CopySheet({ scanner, copy, run, state, onClose, onAnother }: Props) {
  const [source, setSource] = useState<ScanSource>("platen");
  const [copies, setCopies] = useState(1);
  const [color, setColor] = useState(false);
  const [preview, setPreview] = useState(loadCopyPreview);
  const box = useRef<HTMLDivElement>(null);
  const leaving = useDialogLeaving();
  const ids = useId();
  const titleId = `${ids}-titolo`;

  // Come la modalità scansione dell'editor: lo scanner si cerca solo quando serve
  const { ensureLoaded, caps, target } = scanner;
  useEffect(() => ensureLoaded(), [ensureLoaded]);
  // Lo stato dell'alimentatore solo con l'alimentatore scelto e fermo
  const feeder = source === "feeder";
  const adf = useFeederStatus(target, feeder && !!caps?.adf && scanner.phase === null);
  // Senza alimentatore la scelta non si mostra: si copia dal vetro
  const hasFeeder = !caps || caps.adf;
  useEffect(() => {
    if (!hasFeeder) setSource("platen");
  }, [hasFeeder]);

  const rs = run.state;
  const step = stepOf(copy, rs);
  const feederTone = feeder && adf ? FEEDER_TONE[adf] : null;
  // Lo scanner ancora da trovare, un'altra stampa in corso o l'alimentatore che non può: la copia non parte
  const off = (!target && scanner.finding) || (step.kind === "choices" && isRunning(rs)) || feederTone !== null;

  // Il focus entra nel foglio; Esc lo chiude (anche durante la copia, che continua), Tab gira dentro di lui
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    // Mentre esce i tasti sono già della Scrivania
    if (leaving) return;
    box.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      const sheet = box.current;
      if (e.key !== "Tab" || !sheet) return;
      // Sempre a mano: WebKit su Mac salta i pulsanti con Tab, e il focus uscirebbe
      e.preventDefault();
      const items = Array.from(sheet.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (!items.length) return sheet.focus({ preventScroll: true });
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (at <= 0 ? items.length - 1 : at - 1) : at < 0 || at === items.length - 1 ? 0 : at + 1;
      items[next]?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [leaving]);
  // Cambiando vista il pulsante premuto sparisce o si spegne: il focus resta nel foglio
  useEffect(() => {
    const sheet = box.current;
    const at = document.activeElement;
    if (sheet && (!sheet.contains(at) || (at as HTMLButtonElement | null)?.disabled)) sheet.focus({ preventScroll: true });
  }, [step.kind]);

  const togglePreview = () => {
    const next = !preview;
    setPreview(next);
    saveCopyPreview(next);
  };

  let side: ReactNode;
  if (step.kind === "scanning" || step.kind === "printing") {
    side = <CopyProgress scanner={scanner} run={run} state={state} printing={step.kind === "printing"} copies={copies} />;
  } else if (step.kind === "finished") {
    side = (
      <>
        <div className={css({ flex: 1, minH: 0, mt: "10px" })}>
          <div role="status" className={css({ display: "flex", flexDirection: "column", gap: "8px", mt: "20px" })}>
            <Check size={34} strokeWidth={2} aria-hidden="true" className={css({ color: "success" })} />
            <b className={css({ fontSize: "20px", fontWeight: 700 })}>
              {step.copies === 1 ? "È uscita 1 copia" : `Sono uscite ${step.copies} copie`}
            </b>
            <span className={css({ color: "muted" })}>
              {source === "platen" ? "Il foglio originale è ancora sul vetro." : "Gli originali sono usciti dall'alimentatore."}
            </span>
          </div>
        </div>
        <div className={footer}>
          <button type="button" className={secondaryButton} onClick={onAnother}>
            Un'altra copia
          </button>
          <button type="button" className={primaryButton} onClick={onClose}>
            Fatto
          </button>
        </div>
      </>
    );
  } else {
    const note = step.note ?? (feeder ? { text: feederHint(adf), tone: feederTone } : null);
    side = (
      <>
        <div className={css({ flex: 1, minH: 0, mt: "10px" })}>
          {hasFeeder && (
            <Row label="Da dove">
              <Segmented
                label="Da dove"
                hideLabel
                inline
                value={source}
                onChange={setSource}
                options={[
                  { value: "platen", label: "Dal vetro", disabled: !!caps && !inputFor(caps, "platen") },
                  { value: "feeder", label: "Dall'alimentatore" },
                ]}
              />
            </Row>
          )}
          <Row label="Copie">
            <span className={css({ display: "inline-flex", alignItems: "center", gap: "10px" })}>
              <button type="button" className={stepButton} aria-label="Una copia in meno" disabled={copies <= 1} onClick={() => setCopies((n) => Math.max(1, n - 1))}>
                <Minus size={14} strokeWidth={2} aria-hidden="true" />
              </button>
              <b aria-live="polite" className={css({ fontWeight: 700, fontVariantNumeric: "tabular-nums" })}>
                {copies}
              </b>
              <button
                type="button"
                className={stepButton}
                aria-label="Una copia in più"
                disabled={copies >= MAX_COPIES}
                onClick={() => setCopies((n) => Math.min(MAX_COPIES, n + 1))}
              >
                <Plus size={14} strokeWidth={2} aria-hidden="true" />
              </button>
            </span>
          </Row>
          <Row label="Colore">
            <Segmented
              label="Colore"
              hideLabel
              inline
              value={color ? "color" : "mono"}
              onChange={(v) => setColor(v === "color")}
              options={[
                { value: "color", label: "A colori" },
                { value: "mono", label: "Bianco e nero" },
              ]}
            />
          </Row>
          <Row
            last
            label={
              <>
                <span id={`${ids}-anteprima`}>Prima fammela vedere</span>
                <span id={`${ids}-anteprima-riga`} className={css({ display: "block", color: "muted", fontSize: "12.5px", fontWeight: 400, mt: "1px" })}>
                  Si apre nell'editor: ritagli, poi stampi
                </span>
              </>
            }
          >
            <button
              type="button"
              role="switch"
              aria-checked={preview}
              aria-labelledby={`${ids}-anteprima`}
              aria-describedby={`${ids}-anteprima-riga`}
              onClick={togglePreview}
              className={switchTrack}
            >
              <span className={switchKnob} />
            </button>
          </Row>
        </div>
        <Unfold open={!!note}>{note && <NoteRow note={note} />}</Unfold>
        <div className={footer}>
          <button type="button" className={ghostButton} onClick={onClose}>
            Annulla
          </button>
          <button type="button" className={primaryButton} disabled={off} onClick={() => void copy.start({ source, copies, color, preview })}>
            <Copy size={16} strokeWidth={2} aria-hidden="true" />
            {copies === 1 ? "Fai 1 copia" : `Fai ${copies} copie`}
          </button>
        </div>
      </>
    );
  }

  return (
    <DialogBox ref={box} aria-labelledby={titleId} className={sheet}>
      <div className={illustration}>
        {source === "platen" ? (
          <>
            <Glass />
            <p className={hint}>
              Foglio sul vetro a faccia in giù, nell'angolo con la freccia.{hasFeeder && " Più fogli? Usa l'alimentatore."}
            </p>
          </>
        ) : (
          <>
            <Feeder />
            <p className={hint}>Fogli a faccia in su nell'alimentatore, fino a 35.</p>
          </>
        )}
      </div>

      <div className={css({ flex: 1, minW: 0, display: "flex", flexDirection: "column", p: "26px 26px 22px", overflowY: "auto" })}>
        <h2 id={titleId} className={css(titleRaw, { m: 0, fontSize: "26px", fontWeight: 700, letterSpacing: "-.02em", lineHeight: 1.1, fontVariationSettings: '"opsz" 72' })}>
          Fotocopia
        </h2>
        {side}
      </div>

      <button type="button" aria-label="Chiudi" title="Chiudi" onClick={onClose} className={closeButton}>
        <X size={18} strokeWidth={2} aria-hidden="true" />
      </button>
    </DialogBox>
  );
}

/** Una riga delle opzioni: l'etichetta a sinistra, il controllo a destra */
function Row({ label, last = false, children }: { label: ReactNode; last?: boolean; children: ReactNode }) {
  return (
    <div className={last ? rowLast : row}>
      <span className={css({ fontSize: "14px", fontWeight: 550 })}>{label}</span>
      {children}
    </div>
  );
}

const NOTE_ICON = { ambra: TriangleAlert, rosso: CircleAlert } as const;

/** La riga sopra i pulsanti: lo stato dell'alimentatore, un errore o perché la copia non parte */
function NoteRow({ note }: { note: Note }) {
  const Icon = note.tone ? NOTE_ICON[note.tone] : Info;
  return (
    <div data-tone={note.tone ?? undefined} role={note.tone === "rosso" ? "alert" : "status"} className={noteRow}>
      <Icon size={18} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0, color: note.tone === "rosso" ? "error" : note.tone === "ambra" ? "warning" : "muted" })} />
      <span data-selectable className={css({ fontSize: "13.5px", fontWeight: 500, lineHeight: 1.4 })}>
        {note.text}
      </span>
    </div>
  );
}

/** La copia in corso: i passi Scansione e Stampa, o l'avviso che ferma la stampa */
function CopyProgress({
  scanner,
  run,
  state,
  printing,
  copies,
}: {
  scanner: ScannerState;
  run: PrintRun;
  state: PrinterStatusState;
  printing: boolean;
  copies: number;
}) {
  const rs = run.state;
  // Le pagine arrivate dallo scanner, per dire a che punto è la scansione finita
  const { phase, cancelling } = scanner;
  const [scanned, setScanned] = useState(0);
  const page = phase && "page" in phase ? phase.page : 0;
  useEffect(() => {
    if (page > 0) setScanned((n) => Math.max(n, page));
  }, [page]);

  // Come nell'editor: solo un avviso che ferma la stampa sospende la vista "in stampa"
  const halt = printing && rs && rs.phase !== "turn" ? haltFor(rs, state.status, state.error) : undefined;
  if (printing && rs && halt) {
    return (
      <div className={css({ mt: "10px" })}>
        <RunPaused
          run={rs}
          alert={halt}
          fileName={run.info?.fileName ?? ""}
          summaryText={run.info?.summary ?? ""}
          state={state}
          canceling={run.canceling}
          onCancel={run.cancel}
        />
      </div>
    );
  }

  // La scansione finita (anche mentre la copia legge le pagine): tutte le pagine arrivate
  const scanDone = printing || (!phase && scanned > 0);
  const pages = rs?.pages ?? Math.max(scanned, 1);
  const scanText = scanDone ? `Pagina ${pages} di ${pages}` : cancelling ? "Annullo…" : phase ? progressText(phase) : "Preparo lo scanner…";
  const total = rs?.copies ?? copies;
  const current = rs?.current;
  const printText = printing
    ? `Copia ${current?.copy ?? 1} di ${total}${pages > 1 && current?.page ? ` · pagina ${current.page} di ${pages}` : ""}`
    : `${plural(total, "copia", "copie")}, dopo la scansione`;
  const canceling = printing ? run.canceling : cancelling || !phase;

  return (
    <>
      <div role="status" className={css({ flex: 1, minH: 0, mt: "10px" })}>
        <CopyStep label="Scansione" text={scanText} done={scanDone} active={!scanDone} />
        <CopyStep label="Stampa" text={printText} done={false} active={printing} />
      </div>
      <div className={css({ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" })}>
        <span className={css({ color: "muted", fontSize: "13px" })}>Puoi chiudere: la copia continua.</span>
        <button type="button" className={dangerButton} disabled={canceling} onClick={printing ? run.cancel : scanner.cancel}>
          Annulla la copia
        </button>
      </div>
    </>
  );
}

/** Un passo della copia: il segno (fatto, in corso, da fare), il nome e come va */
function CopyStep({ label, text, done, active }: { label: string; text: string; done: boolean; active: boolean }) {
  return (
    <div className={css({ display: "flex", gap: "12px", py: "10px" })}>
      <span aria-hidden="true" className={stepMark} data-state={done ? "done" : active ? "active" : undefined}>
        {done ? <Check size={13} strokeWidth={2} /> : active && <span className={css({ w: "8px", h: "8px", borderRadius: "50%", bg: "primary" })} />}
      </span>
      <div>
        <b className={css({ display: "block", fontSize: "14px", fontWeight: 700 })}>{label}</b>
        <span className={css({ color: "muted", fontSize: "13px", fontVariantNumeric: "tabular-nums" })}>{text}</span>
      </div>
    </div>
  );
}

/** Le righe del foglio disegnato (`.ln` delle tavole cp): quante ne stanno nella carta, sotto il titolo */
const LINES = [100, 92, 96, 70, 100, 88];

/** La stampante aperta: il foglio sul vetro, nell'angolo con la freccia */
function Glass() {
  return (
    <div aria-hidden="true" className={css({ w: "240px", h: "190px", borderRadius: "14px", bg: "scanner.body", p: "16px", boxShadow: "inset 0 0 0 6px {colors.scanner.rim}", mb: "22px" })}>
      <div className={css({ position: "relative", h: "100%", borderRadius: "4px", backgroundImage: "token(gradients.scannerGlass)" })}>
        <div
          className={css({
            position: "absolute",
            left: 0,
            top: 0,
            w: "104px",
            h: "140px",
            p: "20px 18px",
            opacity: 0.95,
            bg: "paper",
            borderRadius: "sheet",
            boxShadow: "deskSheet",
          })}
        >
          <div data-drawn className={css({ display: "flex", flexDirection: "column", gap: "9px" })}>
            <span className={css({ display: "block", h: "9px", w: "48%", bg: "sketch.heading", borderRadius: "1px", mb: "6px" })} />
            {LINES.map((w, i) => (
              <span key={i} className={css({ display: "block", h: "4px", bg: "sketch.line", borderRadius: "1px" })} style={{ width: `${w}%` }} />
            ))}
          </div>
        </div>
        <span
          className={css({
            position: "absolute",
            left: "-2px",
            top: "-2px",
            w: 0,
            h: 0,
            borderLeft: "16px solid {colors.ink.yellow}",
            borderBottom: "16px solid transparent",
          })}
        />
      </div>
    </div>
  );
}

/** La stampante con l'alimentatore: il vassoio in alto e la fessura */
function Feeder() {
  return (
    <div aria-hidden="true" className={css({ position: "relative", w: "240px", h: "190px", borderRadius: "14px", bg: "scanner.body", display: "grid", placeItems: "center" })}>
      <div className={css({ position: "absolute", top: "-24px", left: "60px", right: "60px", h: "70px", borderRadius: "6px 6px 0 0", bg: "scanner.rim" })} />
      <div className={css({ position: "relative", w: "120px", h: "20px", borderRadius: "3px", bg: "scanner.slot" })} />
    </div>
  );
}

// Il foglio della tavola: 680 × 470, a metà della Scrivania (a destra della
// barra laterale) e a 110 px dall'alto in una finestra alta 720
const sheet = css({
  position: "absolute",
  left: "max(16px, calc(token(sizes.sidebar) + (100% - token(sizes.sidebar) - 680px) / 2))",
  top: "max(16px, calc(50% - 250px))",
  w: "680px",
  h: "470px",
  maxW: "calc(100% - 32px)",
  maxH: "calc(100% - 32px)",
  display: "flex",
  overflow: "hidden",
  bg: "popover.bg",
  color: "text",
  borderRadius: "card",
  boxShadow: "dialog",
  fontSize: "15px",
  lineHeight: 1.4,
  _focus: { outline: "none" },
});

const illustration = css({
  w: "290px",
  flexShrink: 0,
  bg: "zone",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: "22px",
  p: "28px",
});

const hint = css({ m: 0, textAlign: "center", color: "muted", fontSize: "13px" });

const closeButton = css({
  position: "absolute",
  top: "7px",
  right: "7px",
  w: "32px",
  h: "32px",
  p: 0,
  borderRadius: "button",
  border: 0,
  bg: "transparent",
  color: "muted",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  transition: "color {durations.ctl} {easings.ctl}",
  // Il bersaglio resta grande quanto un dito
  _before: { content: '""', position: "absolute", inset: "-6px" },
  // Sopra e premuto cambia solo il colore, come i pulsanti testuali
  "&:hover": { color: "ctl.ghostHover" },
  "&:active, &:active:hover": { color: "ctl.ghostActive" },
});

const rowRaw = css.raw({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "12px",
  minH: "48px",
  borderBottom: "1px solid {colors.rowDivider}",
});
const row = css(rowRaw);
const rowLast = css(rowRaw, { borderBottom: 0 });

const stepButton = css({
  position: "relative",
  w: "28px",
  h: "28px",
  p: 0,
  borderRadius: "7px",
  border: 0,
  bg: "ctl.surface",
  color: "text",
  boxShadow: "inset 0 0 0 1px {colors.ctl.line}",
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  transition: "background {durations.ctl} {easings.ctl}, box-shadow {durations.ctl} {easings.ctl}",
  // Il bersaglio più grande del disegno, senza toccare il numero
  _before: { content: '""', position: "absolute", inset: "-8px -4px" },
  "&:hover:enabled": { bg: "ctl.secondaryHover", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  "&:active:enabled, &:active:hover:enabled": { bg: "ctl.secondaryActive", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  _disabled: { bg: "ctl.fieldOff", color: "ctl.offText", boxShadow: "inset 0 0 0 1px {colors.divider}", cursor: "not-allowed" },
});

const noteRow = css({
  display: "flex",
  alignItems: "center",
  gap: "10px",
  px: "14px",
  py: "10px",
  mb: "14px",
  borderRadius: "10px",
  border: "1px solid",
  bg: "zone",
  borderColor: "divider",
  "&[data-tone=ambra]": { bg: "band.ambra", borderColor: "band.ambraBorder" },
  "&[data-tone=rosso]": { bg: "band.rosso", borderColor: "band.rossoBorder" },
});

// I pulsanti in fondo, centrati sulla stessa riga (Annulla è più basso di "Fai N copie")
const footer = css({ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: "8px" });

// I pulsanti delle tavole cp (`.btn`): 38 px, il principale grande da 46
const smallButton = { minH: "38px", h: "38px", px: "16px", fontSize: "14px" } as const;
const primaryButton = css(buttonPrimaryRaw, { minH: "46px", h: "46px", px: "20px", fontSize: "15px" });
const secondaryButton = css(buttonSecondaryRaw, smallButton);
const dangerButton = css(buttonDangerRaw, smallButton);
const ghostButton = css({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minH: "38px",
  h: "38px",
  px: "8px",
  border: 0,
  borderRadius: "button",
  bg: "transparent",
  color: "ctl.ghostText",
  fontSize: "14px",
  fontWeight: "semibold",
  whiteSpace: "nowrap",
  transition: "color {durations.ctl} {easings.ctl}",
  "&:hover:enabled": { color: "ctl.ghostHover" },
  "&:active:enabled, &:active:hover:enabled": { color: "ctl.ghostActive" },
});

const stepMark = css({
  w: "22px",
  h: "22px",
  flexShrink: 0,
  borderRadius: "50%",
  display: "grid",
  placeItems: "center",
  boxShadow: "inset 0 0 0 2.5px {colors.ctl.line}",
  "&[data-state=done]": { bg: "success", color: "onPrimary", boxShadow: "none" },
  "&[data-state=active]": { boxShadow: "inset 0 0 0 2.5px {colors.primary}" },
});
