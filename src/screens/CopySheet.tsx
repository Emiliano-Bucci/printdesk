// Il foglio Fotocopia sopra la Scrivania (design/proposte-ux/b4-fotocopia.html,
// artboard 06-fotocopia): a sinistra il disegno di dove mettere il foglio, a
// destra da dove, quante copie, il colore, "Fammela vedere prima" e il
// pulsante. Ogni apertura riparte da vetro, 1 copia, bianco e nero; si
// ricorda solo l'interruttore (lib/storage.ts). Finché è aperto il focus resta
// dentro; Chiudi ed Esc lo chiudono (chi lo apre rimette il focus sul riquadro).
//
// La copia (lib/useCopy.ts) si segue qui: in scansione l'avanzamento e Annulla,
// in stampa le viste dell'editor (RunProgress, RunPaused), alla fine quanti
// fogli sono usciti; un errore resta nella riga sotto le scelte. Durante la
// scansione e la stampa Chiudi ed Esc sono spenti: la copia si ferma con Annulla.
import { useEffect, useId, useRef, useState } from "react";
import { CircleAlert, Copy, Info, Minus, Plus, X } from "lucide-react";
import { css } from "../../styled-system/css";
import { token } from "../../styled-system/tokens";
import type { ScanSource } from "../api";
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
import { buttonPrimary, buttonPrimaryBig, buttonSoft, Spinner, titleRaw } from "../ui";
import { RunPaused } from "./editor/RunPaused";
import { RunProgress } from "./editor/RunProgress";
import { outcomeText } from "./editor/RunResult";

interface Props {
  scanner: ScannerState;
  copy: CopyState;
  /** Il giro di stampa dell'app: quello della copia, o un'altra stampa in corso */
  run: PrintRun;
  /** Lo stato della stampante, per gli avvisi che fermano la stampa della copia */
  state: PrinterStatusState;
  /** Chiude il foglio (spento durante la copia) */
  onClose: () => void;
  /** "Un'altra copia": a copia finita si torna alle scelte */
  onAnother: () => void;
}

/** Quello che prende il focus con Tab dentro il foglio */
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** La riga sotto le scelte: un errore, o perché ora la copia non parte */
interface Note {
  text: string;
  error: boolean;
}

/** Cosa mostra il foglio a destra */
type Step =
  | { kind: "choices"; note: Note | null }
  | { kind: "scanning" }
  | { kind: "printing" }
  | { kind: "finished"; sheets: number };

/** Dove è arrivata la copia: l'esito di useCopy e, partita la stampa, il giro di stampa */
function stepOf(copy: CopyState, run: RunState | null): Step {
  if (copy.busy) return { kind: "scanning" };
  const { outcome } = copy;
  if (outcome?.kind === "printed") {
    // Partita la stampa, prima che il giro dica a che punto è: già in stampa
    if (!run || isRunning(run)) return { kind: "printing" };
    if (run.phase === "done") return { kind: "finished", sheets: run.total };
    const canceled = run.phase === "canceled";
    const what = canceled ? "Copia annullata." : (run.error ?? "La stampa della copia non è riuscita.");
    return { kind: "choices", note: { text: `${what} ${outcomeText(run)}`, error: !canceled } };
  }
  if (outcome?.kind === "error") return { kind: "choices", note: { text: outcome.text, error: true } };
  // Un'altra stampa in corso: la stampante ne fa una alla volta
  if (isRunning(run)) return { kind: "choices", note: { text: "Non durante una stampa: la copia può partire quando ha finito.", error: false } };
  return { kind: "choices", note: null };
}

export function CopySheet({ scanner, copy, run, state, onClose, onAnother }: Props) {
  const [source, setSource] = useState<ScanSource>("platen");
  const [copies, setCopies] = useState(1);
  const [color, setColor] = useState(false);
  const [preview, setPreview] = useState(loadCopyPreview);
  const box = useRef<HTMLDivElement>(null);
  const ids = useId();
  const titleId = `${ids}-titolo`;

  // Come la modalità scansione dell'editor: lo scanner si cerca solo quando serve
  const { ensureLoaded, caps, target } = scanner;
  useEffect(() => ensureLoaded(), [ensureLoaded]);
  // Lo stato dell'alimentatore solo con l'alimentatore scelto e fermo
  const adf = useFeederStatus(target, source === "feeder" && !!caps?.adf && scanner.phase === null);

  const rs = run.state;
  const step = stepOf(copy, rs);
  // Durante la copia il foglio non si chiude e le scelte non cambiano
  const working = step.kind === "scanning" || step.kind === "printing";
  // Lo scanner ancora da trovare, o un'altra stampa in corso: la copia non parte
  const off = working || (!target && scanner.finding) || (step.kind === "choices" && isRunning(rs));

  // Il focus entra nel foglio; Esc lo chiude, Tab gira dentro di lui
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const workingRef = useRef(working);
  workingRef.current = working;
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (!workingRef.current) onCloseRef.current();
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
  }, []);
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

  let side;
  if (step.kind === "printing") {
    side = <CopyRun run={run} state={state} />;
  } else if (step.kind === "finished") {
    side = (
      <>
        <Line text={`Copia finita: ${plural(step.sheets, "foglio stampato", "fogli stampati")}.`} />
        <div className={css({ display: "flex", gap: "10px", flexWrap: "wrap" })}>
          <button type="button" className={buttonPrimary} onClick={onAnother}>
            <Copy size={16} strokeWidth={2} aria-hidden="true" />
            Un'altra copia
          </button>
          <button type="button" className={buttonSoft} onClick={onClose}>
            Chiudi
          </button>
        </div>
      </>
    );
  } else {
    side = (
      <>
        <Segmented
          label="Da dove"
          hideLabel
          dense
          value={source}
          onChange={setSource}
          disabled={working}
          options={[
            { value: "platen", label: "Dal vetro", disabled: !!caps && !inputFor(caps, "platen") },
            {
              value: "feeder",
              label: "Dall'alimentatore",
              disabled: !!caps && !caps.adf,
              title: caps && !caps.adf ? "Questa stampante non ha l'alimentatore" : undefined,
            },
          ]}
        />
        <div className={css({ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" })}>
          <span className={css({ fontSize: "14px", fontWeight: "medium" })}>Copie</span>
          <span className={css({ display: "inline-flex", alignItems: "center", gap: "4px" })}>
            <button type="button" className={stepButton} aria-label="Una copia in meno" disabled={working || copies <= 1} onClick={() => setCopies((n) => Math.max(1, n - 1))}>
              <Minus size={16} strokeWidth={2} aria-hidden="true" />
            </button>
            <b aria-live="polite" className={css({ minW: "24px", textAlign: "center", fontSize: "17px", fontVariantNumeric: "tabular-nums" })}>
              {copies}
            </b>
            <button
              type="button"
              className={stepButton}
              aria-label="Una copia in più"
              disabled={working || copies >= MAX_COPIES}
              onClick={() => setCopies((n) => Math.min(MAX_COPIES, n + 1))}
            >
              <Plus size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </span>
        </div>
        <Segmented
          label="Colore"
          hideLabel
          dense
          value={color ? "color" : "mono"}
          onChange={(v) => setColor(v === "color")}
          disabled={working}
          options={[
            { value: "color", label: "A colori" },
            { value: "mono", label: "Bianco e nero" },
          ]}
        />
        <div className={css({ display: "flex", alignItems: "center", gap: "12px", borderTop: "1px solid {colors.divider}", pt: "12px" })}>
          <button
            type="button"
            role="switch"
            aria-checked={preview}
            aria-labelledby={`${ids}-anteprima`}
            aria-describedby={`${ids}-anteprima-riga`}
            onClick={togglePreview}
            disabled={working}
            className={switchTrack}
            data-on={preview || undefined}
          >
            <span className={switchKnob} />
          </button>
          <span className={css({ flex: 1, minW: 0, fontSize: "13px", lineHeight: 1.35 })}>
            <b id={`${ids}-anteprima`}>Fammela vedere prima</b>
            <br />
            <span id={`${ids}-anteprima-riga`} className={css({ color: "muted" })}>
              Se la accendi, la copia si apre nell'editor: ritagli e poi stampi.
            </span>
          </span>
        </div>
        {step.kind === "scanning" ? (
          <ScanLine scanner={scanner} />
        ) : (
          step.kind === "choices" && step.note && <Line text={step.note.text} error={step.note.error} />
        )}
        <button
          type="button"
          className={buttonPrimaryBig}
          disabled={off}
          onClick={() => void copy.start({ source, copies, color, preview })}
        >
          <Copy size={18} strokeWidth={2} aria-hidden="true" />
          {copies === 1 ? "Fai 1 copia" : `Fai ${copies} copie`}
        </button>
      </>
    );
  }

  return (
    <div
      className={css({ position: "fixed", inset: 0, zIndex: 10, bg: "prussian/48" })}
      // Un clic sul velo non toglie il focus al foglio
      onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()}
    >
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={sheet}>
        <button
          type="button"
          aria-label="Chiudi"
          title={working ? "Non durante la copia: fermala con Annulla" : "Chiudi"}
          onClick={onClose}
          disabled={working}
          className={closeButton}
        >
          <X size={16} strokeWidth={2} aria-hidden="true" />
        </button>

        <div className={illustration}>
          {source === "platen" ? <Glass /> : <Feeder />}
          <p aria-live="polite" className={css({ m: 0 })}>
            {source === "platen" ? (
              <>
                <b className={css({ color: "text" })}>Foglio sul vetro</b>, a faccia in giù, nell'angolo con la freccia. Più fogli? Mettili
                nell'alimentatore.
              </>
            ) : (
              feederHint(adf)
            )}
          </p>
        </div>

        <div className={css({ display: "flex", flexDirection: "column", gap: "14px", minW: 0 })}>
          <h2 id={titleId} className={css(titleRaw, { m: 0, fontSize: "28px", lineHeight: 1.1 })}>
            Fotocopia
          </h2>
          {side}
        </div>
      </div>
    </div>
  );
}

/** La stampa della copia: le viste dell'editor, l'avviso che la ferma o come va */
function CopyRun({ run, state }: { run: PrintRun; state: PrinterStatusState }) {
  const rs = run.state;
  if (!rs) return <Line text="Preparo la stampa…" busy />;
  const fileName = run.info?.fileName ?? "";
  const summaryText = run.info?.summary ?? "";
  // Come nell'editor: solo un avviso che ferma la stampa sospende la vista "in stampa"
  const halt = rs.phase !== "turn" ? haltFor(rs, state.status, state.error) : undefined;
  if (halt) {
    return (
      <RunPaused
        run={rs}
        alert={halt}
        fileName={fileName}
        summaryText={summaryText}
        state={state}
        canceling={run.canceling}
        onCancel={run.cancel}
      />
    );
  }
  return <RunProgress run={rs} fileName={fileName} summaryText={summaryText} canceling={run.canceling} onCancel={run.cancel} />;
}

/** La scansione della copia: come va, e Annulla finché lo scanner lavora */
function ScanLine({ scanner }: { scanner: ScannerState }) {
  const { phase, cancelling } = scanner;
  // Finita la scansione, la copia legge le pagine prima di stamparle
  const text = cancelling ? "Annullo…" : phase ? progressText(phase) : "Preparo la copia…";
  return (
    <div className={css({ display: "flex", alignItems: "center", gap: "12px" })}>
      <Line text={text} busy />
      <button
        type="button"
        className={buttonSoft}
        onClick={scanner.cancel}
        disabled={!phase || cancelling}
        style={{ color: token.var("colors.error"), background: token.var("colors.errorSoft") }}
      >
        Annulla
      </button>
    </div>
  );
}

/** Una riga di testo con la sua icona: la rotella, l'avviso o l'informazione */
function Line({ text, busy = false, error = false }: { text: string; busy?: boolean; error?: boolean }) {
  return (
    <p
      role={error ? "alert" : "status"}
      data-selectable
      className={css({
        m: 0,
        flex: 1,
        minW: 0,
        display: "flex",
        alignItems: "flex-start",
        gap: "8px",
        fontSize: "14px",
        lineHeight: 1.45,
        color: error ? "error" : "muted",
      })}
    >
      {/* Icona sempre presente, così il testo non si sposta quando compare la rotella */}
      <span aria-hidden="true" className={css({ flexShrink: 0, display: "flex", w: "14px", pt: "3px" })}>
        {busy ? <Spinner size={14} /> : error ? <CircleAlert size={14} strokeWidth={2} /> : <Info size={14} strokeWidth={2} />}
      </span>
      <span>{text}</span>
    </p>
  );
}

/** Il vetro con il foglio nell'angolo segnato */
function Glass() {
  return (
    <div aria-hidden="true" className={css(trayRaw)}>
      <div className={css(paperRaw, { position: "absolute", left: "10px", top: "10px" })}>
        <PaperLines />
      </div>
      <span
        className={css({
          position: "absolute",
          left: "6px",
          top: "6px",
          w: "12px",
          h: "12px",
          borderLeft: "3px solid",
          borderTop: "3px solid",
          borderColor: "primary",
        })}
      />
    </div>
  );
}

/** L'alimentatore con i fogli a faccia in su */
function Feeder() {
  return (
    <div aria-hidden="true" className={css(trayRaw)}>
      {[0, 1, 2].map((i) => (
        <div key={i} className={css(paperRaw, { position: "absolute" })} style={{ left: 47 + i * 6, top: 13 + i * 3 }}>
          {i === 2 && <PaperLines />}
        </div>
      ))}
    </div>
  );
}

/** Il titolo e le righe del foglio disegnato (.lines di design/proposte-ux/stile.css) */
function PaperLines() {
  return (
    <div className={css({ display: "flex", flexDirection: "column", gap: "6%", p: "10% 11%", h: "100%" })}>
      <b className={css({ display: "block", h: "9px", w: "55%", bg: "paper.heading", borderRadius: "2px" })} />
      {[100, 94, 97, 70, 100].map((w, i) => (
        <b key={i} className={css({ display: "block", h: "4px", bg: "paper.line", borderRadius: "2px" })} style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}

const sheet = css({
  position: "absolute",
  left: "50%",
  top: "50%",
  transform: "translate(-50%, -50%)",
  w: "640px",
  bg: "card",
  color: "text",
  borderRadius: "24px",
  p: "26px 28px 24px",
  boxShadow: "tileHover",
  display: "grid",
  gridTemplateColumns: "210px 1fr",
  gap: "26px",
  // Come il design, che non ha il line-height 1.5 del preflight
  lineHeight: "normal",
  // La stampa ferma da un avviso allunga il foglio: si scorre dentro, non esce dalla finestra
  maxH: "calc(100vh - 32px)",
  overflowY: "auto",
  _focus: { outline: "none" },
});

const closeButton = css({
  position: "absolute",
  top: "14px",
  right: "14px",
  w: "touch",
  h: "touch",
  borderRadius: "50%",
  border: 0,
  bg: "zone",
  color: "primary",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  transition: "background .15s, opacity .15s",
  _hover: { _enabled: { bg: "soft" } },
  _disabled: { opacity: 0.45 },
});

const illustration = css({
  bg: "zone",
  borderRadius: "18px",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: "12px",
  p: "18px",
  textAlign: "center",
  fontSize: "13px",
  color: "muted",
});

const trayRaw = css.raw({
  position: "relative",
  flexShrink: 0,
  w: "150px",
  h: "104px",
  borderRadius: "10px",
  // Il vetro: dal cielo al blu del titolo del foglio, con il bordo della cornice
  background: "linear-gradient(160deg, {colors.onPrussian.sky}, {colors.paper.heading})",
  boxShadow: "inset 0 0 0 4px {colors.paper.tint}",
});

const paperRaw = css.raw({
  w: "56px",
  h: "78px",
  bg: "paper",
  borderRadius: "3px",
  boxShadow: "paper",
  overflow: "hidden",
});

const stepButton = css({
  w: "38px",
  h: "38px",
  borderRadius: "field",
  border: 0,
  bg: "zone",
  color: "primary",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
  transition: "background .15s, opacity .15s",
  _hover: { _enabled: { bg: "soft" } },
  _disabled: { opacity: 0.45 },
});

const switchTrack = css({
  position: "relative",
  flexShrink: 0,
  w: "46px",
  h: "28px",
  p: 0,
  border: 0,
  borderRadius: "14px",
  bg: "fieldBorder",
  transition: "background .15s, opacity .15s",
  _disabled: { opacity: 0.45 },
  // Il bersaglio resta grande quanto un dito, anche se l'interruttore è più piccolo
  _before: { content: '""', position: "absolute", inset: "-8px" },
  "&[data-on]": { bg: "primary" },
});

const switchKnob = css({
  position: "absolute",
  top: "3px",
  left: "3px",
  w: "22px",
  h: "22px",
  borderRadius: "50%",
  bg: "onPrimary",
  transition: "transform .15s",
  "[data-on] > &": { transform: "translateX(18px)" },
});
