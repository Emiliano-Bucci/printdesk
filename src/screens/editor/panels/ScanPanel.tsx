// Il pannello "Scansiona più pagine" dell'editor (design/proposte-ux/
// b5-scansione-multipagina.html, artboard 07-scansione-piu-pagine): da dove,
// colore e qualità, la pagina in corso con la sua stima, i consigli e i
// pulsanti. Ogni scansione è temporanea (start_scan con keep "temp"): le
// pagine lette entrano in fondo alla colonna dell'editor, la prima apre il
// documento "Nuova scansione". "Fatto" salva le pagine della colonna, nel suo
// ordine, in un PDF solo in Documenti. Qui anche il foglio disegnato al
// centro, con la riga di luce e la pastiglia della pagina in corso.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, Plus, ScanLine } from "lucide-react";
import { css } from "../../../../styled-system/css";
import { asCommandError, MAX_SAVED_PAGES, type ArchiveEntry, type ScanSettings } from "../../../api";
import { Segmented } from "../../../components/Segmented";
import {
  estimateChangeIn,
  feederHint,
  incompleteScanText,
  inputFor,
  pageEstimate,
  qualityOptions,
  scanErrorText,
  scanModeDetail,
  scanName,
  supportsColor,
  withCause,
  type PageEstimate,
} from "../../../lib/scan";
import { CROP_DPI } from "../../../lib/pages";
import { readEntry, saveFailure } from "../../../lib/useArchive";
import { useFeederStatus } from "../../../lib/useFeederStatus";
import type { EditorDraft } from "../../../lib/usePrintDraft";
import type { ScannerState } from "../../../lib/useScanner";
import { plural } from "../../../lib/words";
import { buttonPrimaryRaw, titleRaw } from "../../../ui";

/** Il titolo dell'editor in modalità scansione, e il nome del documento delle pagine */
export const SCAN_TITLE = "Nuova scansione";

/** Ogni quanto, al più, si ricalcola la stima della pagina in corso */
const ESTIMATE_TICK_MS = 100;

const GLASS_HINT = "Metti il foglio sul vetro a faccia in giù, contro l'angolo segnato.";

/** Oltre, save_pages non salva: "Un'altra pagina" si spegne con questo motivo */
const FULL = `Si salvano al massimo ${MAX_SAVED_PAGES} pagine alla volta.`;

/** Salva pagine JPEG come documento nuovo in Documenti: la voce salvata o il testo dell'errore */
export type SavePages = (name: string, dpi: number, pages: readonly Blob[]) => Promise<ArchiveEntry | string>;

/** La modalità scansione dell'editor: le pagine scansionate finora e quella in corso */
export interface ScanSession {
  settings: ScanSettings;
  /** Le pagine nella colonna */
  ready: number;
  /** La pagina in corso, contata dopo quelle della colonna; null senza scansione in corso */
  current: number | null;
  /** Quanto è durata ogni pagina arrivata in questa modalità scansione, in ms */
  durations: readonly number[];
  /** Quando è partita la pagina in corso (Date.now()), per la stima; null se non si stima */
  startedAt: number | null;
  /** Un errore o la scansione incompleta, nel riquadro dei consigli */
  message: string | null;
  /** La riga sotto il titolo: "Dal vetro · 2 pagine pronte, la 3ª in corso" */
  detail: string;
  /** "Fatto" sta salvando le pagine in Documenti */
  saving: boolean;
  scan: () => void;
  stop: () => void;
  /** "Fatto": le pagine della colonna, nel suo ordine, in un PDF solo in Documenti */
  done: () => void;
}

/**
 * Le scansioni della modalità scansione, per l'editor; con `scanner` null
 * (fuori dalla modalità) non fa niente e riparte da zero. Salvate le pagine
 * con "Fatto", il documento prende il nome di quello salvato e `onSaved` dice
 * all'editor di lasciare la modalità scansione.
 */
export function useScanSession(
  scanner: ScannerState | null,
  draft: EditorDraft,
  onSavePages: SavePages,
  onSaved: (entry: ArchiveEntry) => void,
): ScanSession | null {
  const on = scanner !== null;
  const phase = scanner?.phase ?? null;
  const [durations, setDurations] = useState<readonly number[]>([]);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  // La pagina della scansione a cui è arrivato lo scanner (l'alimentatore ne fa più d'una)
  const [scanPage, setScanPage] = useState(1);
  // La scansione e la lettura delle sue pagine, fino a quando entrano nel documento
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const working = useRef(false);
  // Un salvataggio solo: il secondo clic, prima che React ridisegni il pulsante, non riparte
  const savingRef = useRef(false);
  const active = useRef(on);
  const latest = useRef({ scanner, draft, onSavePages, onSaved });
  latest.current = { scanner, draft, onSavePages, onSaved };
  // La pagina che lo scanner sta leggendo e quando è partita
  const running = useRef<{ page: number; at: number } | null>(null);

  useEffect(() => {
    active.current = on;
    if (on) return;
    setDurations([]);
    setStartedAt(null);
    setMessage(null);
    running.current = null;
  }, [on]);
  useEffect(
    () => () => {
      active.current = false;
    },
    [],
  );

  // La durata di ogni pagina, dall'avanzamento `scanning` all'arrivo, con
  // l'ora degli avanzamenti (non quella di React, che li mostra dopo). Gli
  // avanzamenti vicini arrivano insieme (l'arrivo di una pagina e la partenza
  // della dopo, l'ultima e il salvataggio): conta che la pagina sia passata
  // oltre. Annullata o fallita, la pagina non conta.
  useEffect(() => {
    if (!on) return;
    const now = (phase && "at" in phase ? phase.at : undefined) ?? Date.now();
    const was = running.current;
    if (phase?.step === "scanning") {
      if (was?.page === phase.page) return;
      if (was) setDurations((d) => [...d, now - was.at]);
      running.current = { page: phase.page, at: now };
      setStartedAt(now);
      setScanPage(phase.page);
      return;
    }
    if (was && (phase?.step === "received" || phase?.step === "saving")) setDurations((d) => [...d, now - was.at]);
    if (phase?.step === "starting") setScanPage(1);
    running.current = null;
    setStartedAt(null);
  }, [on, phase]);

  const scan = useCallback(async () => {
    const { scanner: s, draft: d } = latest.current;
    if (!s || working.current || savingRef.current || (d.list?.order.length ?? 0) >= MAX_SAVED_PAGES) return;
    working.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const { entry, incomplete } = await s.scanTemp(s.settings);
      const read = await readEntry(entry.id);
      if (!active.current) return;
      if (typeof read === "string") return setMessage(read);
      const d = latest.current.draft;
      if (read.files.length > 0) {
        // La prima pagina apre il documento, le altre vanno in fondo alla colonna
        if (d.doc && !d.error) d.add(read.files);
        else d.openArchived(read.files, SCAN_TITLE);
      }
      if (incomplete) setMessage(incompleteScanText(incomplete.pages, incomplete.reason));
    } catch (e) {
      // Fermata con "Ferma la scansione": niente da dire
      if (active.current) setMessage(scanErrorText(asCommandError(e)));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }, []);

  const stop = useCallback(() => latest.current.scanner?.cancel(), []);

  const done = useCallback(async () => {
    const { scanner: s, draft: d } = latest.current;
    const order = d.list?.order ?? [];
    if (!s || s.phase || working.current || savingRef.current || d.counting || !d.doc || order.length === 0) return;
    if (order.length > MAX_SAVED_PAGES) return setMessage(FULL);
    savingRef.current = true;
    setSaving(true);
    setMessage(null);
    try {
      // Le pagine arrivano nell'ordine del documento: vanno in quello della colonna
      const saved = await d.pageJpegs().then(
        (jpegs) => latest.current.onSavePages(scanName(new Date()), CROP_DPI, order.map((p) => jpegs[p - 1])),
        (e: unknown) => saveFailure(e),
      );
      if (!active.current) return;
      if (typeof saved === "string") return setMessage(saved);
      latest.current.draft.rename(saved.name);
      latest.current.onSaved(saved);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, []);

  if (!scanner) return null;
  const ready = draft.list?.order.length ?? 0;
  const inProgress = phase !== null || busy || draft.counting;
  const page = phase?.step === "scanning" || phase?.step === "received" ? phase.page : phase?.step === "starting" ? 1 : scanPage;
  const current = inProgress ? ready + page : null;
  const { settings } = scanner;
  return {
    settings,
    ready,
    current,
    durations,
    startedAt: phase?.step === "scanning" ? (phase.at ?? startedAt) : null,
    message: message ?? draft.addError ?? draft.error,
    detail: scanModeDetail(settings.source, ready, current),
    saving,
    scan: () => void scan(),
    stop,
    done: () => void done(),
  };
}

/**
 * La stima della pagina in corso, ricalcolata ogni 100 ms e proprio quando
 * cambia (la percentuale o i secondi): con l'orologio fermo dei test resta
 * quella del momento giusto.
 */
function useEstimate(durations: readonly number[], startedAt: number | null): PageEstimate | null {
  const [, setTick] = useState(0);
  const estimate = startedAt === null ? null : pageEstimate(durations, Date.now() - startedAt);
  useEffect(() => {
    if (startedAt === null || durations.length === 0) return;
    const id = setTimeout(() => setTick((t) => t + 1), estimateChangeIn(durations, Date.now() - startedAt, ESTIMATE_TICK_MS));
    return () => clearTimeout(id);
  });
  return estimate;
}

export function ScanPanel({
  scanner,
  session,
  blocked,
}: {
  scanner: ScannerState;
  session: ScanSession;
  /** Perché ora non si scansiona: una stampa in corso (stampa e scansione usano la stessa coda) */
  blocked?: string;
}) {
  const { ensureLoaded } = scanner;
  useEffect(() => ensureLoaded(), [ensureLoaded]);
  const titleId = useId();
  const { caps, settings, target } = scanner;
  const { ready, current, saving } = session;
  const inProgress = current !== null;
  // La colonna è piena: altre pagine non si salverebbero
  const full = ready >= MAX_SAVED_PAGES;
  const input = inputFor(caps, settings.source);
  const platen = inputFor(caps, "platen");
  const adf = useFeederStatus(target, settings.source === "feeder" && !!caps?.adf && !inProgress);
  const estimate = useEstimate(session.durations, session.startedAt);
  const retry = !inProgress && !!scanner.loadError && !scanner.finding;

  // Il riquadro dei consigli: il motivo per non scansionare, un errore, o cosa fare adesso
  let tip: ReactNode;
  let error = false;
  if (!inProgress && blocked) {
    tip = blocked;
  } else if (session.message) {
    tip = session.message;
    error = true;
  } else if (saving) {
    tip = "Salvo le pagine in un PDF in Documenti…";
  } else if (!inProgress && full) {
    tip = FULL;
  } else if (!inProgress && !target && scanner.finding) {
    tip = "Cerco lo scanner della stampante…";
  } else if (retry && scanner.loadError) {
    tip = withCause("Non trovo lo scanner", scanner.loadError.message);
    error = true;
  } else if (settings.source === "feeder") {
    tip = inProgress ? (
      <>
        Quando finisce, rimetti altri fogli e premi <b className={css({ color: "text" })}>Un'altra pagina</b>. Le pagine si possono riordinare
        trascinandole.
      </>
    ) : (
      feederHint(adf)
    );
  } else if (ready > 0 || inProgress) {
    tip = (
      <>
        Quando finisce, gira o cambia il foglio sul vetro e premi <b className={css({ color: "text" })}>Un'altra pagina</b>. Le pagine si
        possono riordinare trascinandole.
      </>
    );
  } else {
    tip = GLASS_HINT;
  }

  const off = !target || !!blocked;
  const total = current ?? ready;
  const phase = scanner.phase;

  return (
    <aside aria-labelledby={titleId} className={panel}>
      <h3 id={titleId} className={heading}>
        Scansiona <span className={css({ color: "primary" })}>più pagine</span>
      </h3>
      <Choice label="Da dove" frozen={inProgress}>
          <Segmented
            label="Da dove"
            hideLabel
            dense
            value={settings.source}
            onChange={(source) => scanner.change({ source })}
            disabled={inProgress}
            options={[
              { value: "platen", label: "Vetro", disabled: !!caps && !platen },
              {
                value: "feeder",
                label: "Alimentatore",
                disabled: !!caps && !caps.adf,
                title: caps && !caps.adf ? "Questa stampante non ha l'alimentatore" : undefined,
              },
            ]}
          />
      </Choice>
      <Choice label="Colore" frozen={inProgress}>
          <Segmented
            label="Colore"
            hideLabel
            dense
            value={settings.color}
            onChange={(color) => scanner.change({ color })}
            disabled={inProgress}
            options={[
              { value: "color", label: "A colori", disabled: !supportsColor(input, "color") },
              { value: "gray", label: "Grigi", disabled: !supportsColor(input, "gray") },
            ]}
          />
      </Choice>
      <Choice label="Qualità" frozen={inProgress}>
          <Segmented
            label="Qualità"
            hideLabel
            dense
            value={settings.resolution}
            onChange={(resolution) => scanner.change({ resolution })}
            disabled={inProgress}
            options={qualityOptions(input).map((o) => ({ value: o.dpi, label: o.name, title: o.label }))}
          />
      </Choice>

      {current !== null && (
        <div>
          <div className={css({ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "13px", mb: "6px" })}>
            <b>Pagina {current}</b>
            {estimate && <span className={css({ color: "muted" })}>{estimate.percent}%</span>}
          </div>
          <div
            role="progressbar"
            aria-label={`Pagina ${current}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={estimate?.percent}
            className={css({ h: "6px", bg: "soft", borderRadius: "3px", overflow: "hidden" })}
          >
            <div className={css({ h: "100%", bg: "primary", borderRadius: "3px" })} style={{ width: `${estimate?.percent ?? 0}%` }} />
          </div>
        </div>
      )}

      <p role="status" data-selectable className={css(tipRaw, error && { color: "error" })}>
        {tip}
      </p>

      <div className={css({ mt: "auto", display: "flex", flexDirection: "column", gap: "10px" })}>
        {retry ? (
          <button type="button" className={primaryBig} onClick={() => void scanner.reload()}>
            Cerca di nuovo lo scanner
          </button>
        ) : ready === 0 && !inProgress ? (
          <button type="button" className={primaryBig} onClick={session.scan} disabled={off} title={blocked}>
            <ScanLine size={18} strokeWidth={2} aria-hidden="true" />
            Scansiona
          </button>
        ) : (
          <button
            type="button"
            className={softBig}
            onClick={session.scan}
            disabled={off || inProgress || saving || full}
            title={blocked ?? (full ? FULL : undefined)}
          >
            <Plus size={16} strokeWidth={2} aria-hidden="true" />
            Un'altra pagina
          </button>
        )}
        {total > 0 && (
          <button type="button" className={primaryBig} onClick={session.done} disabled={inProgress || saving || ready === 0}>
            <Check size={16} strokeWidth={2} aria-hidden="true" />
            {total === 1 ? "Fatto: 1 pagina in un PDF" : `Fatto: ${total} pagine in un PDF`}
          </button>
        )}
        {inProgress && (
          <button
            type="button"
            className={stopButton}
            onClick={session.stop}
            disabled={!phase || phase.step === "saving" || scanner.cancelling}
          >
            Ferma la scansione
          </button>
        )}
      </div>
    </aside>
  );
}

/** Un gruppo di scelte con la sua etichetta. Durante una scansione (`frozen`)
 *  le scelte restano come sono, ferme: si leggono, non si cambiano */
function Choice({ label, frozen, children }: { label: string; frozen: boolean; children: ReactNode }) {
  return (
    <div className={frozen ? frozenLook : undefined}>
      <p className={css({ m: 0, mb: "6px", fontSize: "13px", fontWeight: "semibold", color: "muted" })}>{label}</p>
      {children}
    </div>
  );
}

/**
 * Il centro dell'editor in modalità scansione, senza pagine o con una
 * scansione in corso: il foglio disegnato, con la riga di luce e la pastiglia
 * della pagina in corso mentre lo scanner lavora.
 */
export function ScanStage({ session }: { session: ScanSession }) {
  const estimate = useEstimate(session.durations, session.startedAt);
  const { current } = session;
  return (
    <div className={css({ position: "relative", minW: 0, minH: 0, overflow: "hidden", bg: "zone" })}>
      {current !== null && (
        <span className={badge}>
          {estimate ? `Pagina ${current} · circa ${plural(estimate.seconds, "secondo", "secondi")}` : `Pagina ${current}`}
        </span>
      )}
      <PageSheet sweeping={current !== null} />
    </div>
  );
}

/** La pagina disegnata del design, al centro; con `sweeping` una riga di luce la percorre mentre lo scanner lavora */
function PageSheet({ sweeping }: { sweeping: boolean }) {
  const line = (w: string) => <div className={paperLine} style={{ width: w }} />;
  return (
    <div
      aria-hidden="true"
      className={css({ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" })}
    >
      <div
        className={css({
          position: "relative",
          h: "min(520px, 76%)",
          aspectRatio: "210 / 297",
          boxSizing: "border-box",
          bg: "paper",
          borderRadius: "4px",
          boxShadow: "paper",
          p: "8% 10%",
          display: "flex",
          flexDirection: "column",
          gap: "10px",
          overflow: "hidden",
        })}
      >
        <div className={css({ h: "10px", w: "55%", bg: "paper.heading", borderRadius: "2px" })} />
        {line("100%")}
        {line("94%")}
        {line("97%")}
        {line("70%")}
        <div style={{ height: 8 }} />
        {line("100%")}
        {line("90%")}
        {line("96%")}
        {line("60%")}
        {sweeping && <Sweep />}
      </div>
    </div>
  );
}

/** La riga di luce: scorre con transform sul contenitore alto quanto il foglio, e non sposta il layout */
export function Sweep() {
  return (
    <div
      aria-hidden="true"
      className={css({
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        animation: "scanSweep 2.4s ease-in-out infinite alternate",
        "@media (prefers-reduced-motion: reduce)": { animation: "none", transform: "translateY(50%)" },
      })}
    >
      <div className={css({ h: "3px", bg: "primary", boxShadow: "scanLight" })} />
    </div>
  );
}

const panel = css({
  display: "flex",
  flexDirection: "column",
  gap: "14px",
  minH: 0,
  overflowY: "auto",
  pt: "18px",
  px: "20px",
  pb: "20px",
  bg: "card",
  borderLeft: "1px solid {colors.divider}",
  lineHeight: "normal",
});

const heading = css(titleRaw, { m: 0, fontSize: "22px", lineHeight: "normal" });

// Le scelte ferme durante una scansione hanno l'aspetto di sempre (l'artboard 07)
const frozenLook = css({ "& button:disabled": { opacity: 1, cursor: "default" } });

const tipRaw = css.raw({
  m: 0,
  bg: "zone",
  borderRadius: "14px",
  px: "14px",
  py: "12px",
  fontSize: "13px",
  lineHeight: 1.45,
  color: "muted",
});

const bigRaw = css.raw({ w: "100%", minH: "48px", fontSize: "16px", _disabled: { opacity: 0.55 } });
const primaryBig = css(buttonPrimaryRaw, bigRaw);
const softBig = css(buttonPrimaryRaw, bigRaw, { bg: "soft", color: "primary", _hover: { _enabled: { bg: "softHover" } } });
const stopButton = css(buttonPrimaryRaw, {
  w: "100%",
  bg: "transparent",
  color: "error",
  _hover: { _enabled: { bg: "errorSoft" } },
});

const badge = css({
  position: "absolute",
  top: "18px",
  left: "50%",
  transform: "translateX(-50%)",
  zIndex: 1,
  display: "inline-flex",
  alignItems: "center",
  borderRadius: "pill",
  px: "10px",
  py: "4px",
  fontSize: "12px",
  fontWeight: "semibold",
  lineHeight: 1.2,
  whiteSpace: "nowrap",
  bg: "card",
  color: "primary",
});

const paperLine = css({ h: "5px", bg: "paper.line", borderRadius: "2px" });
