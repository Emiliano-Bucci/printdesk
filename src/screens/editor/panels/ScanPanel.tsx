// La scansione nell'editor (tavole cp/scansione.html, -incorso, -piupagine e
// -alimentatore): a destra le righe Da dove, Colore e Qualità, la fascia con un
// problema e in fondo i pulsanti; al centro il vetro disegnato, o la pagina che
// si riempie mentre arriva. Ogni scansione è temporanea (start_scan con keep
// "temp"): le pagine lette entrano in fondo alla colonna dell'editor, la prima
// apre il documento "Nuova scansione". "Fatto" salva le pagine della colonna,
// nel suo ordine, in un PDF solo in Documenti.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Check, Plus, ScanLine } from "lucide-react";
import { css, cx } from "../../../../styled-system/css";
import { asCommandError, MAX_SAVED_PAGES, type AdfKind, type ArchiveEntry, type CommandError, type ScanSettings } from "../../../api";
import { Band } from "../../../components/Band";
import { Segmented } from "../../../components/Segmented";
import {
  estimateChangeIn,
  feederHint,
  incompleteScanNotice,
  inputFor,
  noticeOf,
  pageEstimate,
  progressText,
  qualityOptions,
  scanErrorNotice,
  scanModeDetail,
  scanName,
  supportsColor,
  withCause,
  type PageEstimate,
  type ScanNotice,
} from "../../../lib/scan";
import { noRepeat, onceAGesture } from "../../../lib/gesture";
import { CROP_DPI, type PageSize } from "../../../lib/pages";
import { chosenPages, type PageList } from "../../../lib/pageRange";
import { readEntry, saveFailure, TRASH_DELAY_MS } from "../../../lib/useArchive";
import { useFeederStatus } from "../../../lib/useFeederStatus";
import type { EditorDraft } from "../../../lib/usePrintDraft";
import type { ScannerState } from "../../../lib/useScanner";
import { plural } from "../../../lib/words";
import { buttonDangerRaw, buttonPrimaryRaw, buttonSecondaryRaw } from "../../../ui";
import { Row } from "./MoreOptions";

/** Il titolo dell'editor in modalità scansione, e il nome del documento delle pagine */
export const SCAN_TITLE = "Nuova scansione";

/** Ogni quanto, al più, si ricalcola la stima della pagina in corso */
const ESTIMATE_TICK_MS = 100;

const GLASS_HINT = "Metti il foglio sul vetro a faccia in giù, contro l'angolo con la freccia.";
const NEXT_GLASS = "Metti il foglio successivo sul vetro e premi Un'altra pagina.";

const SAVED_NOT_OPEN = "La scansione è salvata in Documenti";

/** Oltre, save_pages non salva: "Un'altra pagina" si spegne con questo motivo */
const FULL = `Si salvano al massimo ${MAX_SAVED_PAGES} pagine alla volta.`;

/** Salva pagine JPEG come documento nuovo in Documenti: la voce salvata o il testo dell'errore */
export type SavePages = (name: string, dpi: number, pages: readonly Blob[]) => Promise<ArchiveEntry | string>;

/** Una pagina eliminata, con il posto che aveva (da 1). `last`: era l'unica, e il documento c'è ancora solo per Annulla */
export interface RemovedPage {
  page: number;
  number: number;
  last: boolean;
}

/** La modalità scansione dell'editor: le pagine scansionate finora e quella in corso */
export interface ScanSession {
  settings: ScanSettings;
  /** Le pagine nella colonna, senza quelle eliminate; null senza documento */
  pages: PageList | null;
  /** Quante pagine ci sono nella colonna */
  ready: number;
  /** La pagina in corso, contata dopo quelle della colonna; null senza scansione in corso */
  current: number | null;
  /** Lo scanner ha finito la pagina in corso: è tutta letta e sta entrando nella colonna */
  arrived: boolean;
  /** Quanto è durata ogni pagina arrivata in questa modalità scansione, in ms */
  durations: readonly number[];
  /** Quando è partita la pagina in corso (Date.now()), per la stima; null se non si stima */
  startedAt: number | null;
  /** Lo scanner si sta preparando: la prima pagina non è ancora partita */
  starting: boolean;
  /** Lo stato dell'alimentatore, se è scelto; null se non si sa */
  feeder: AdfKind | null;
  /** Un errore o la scansione incompleta, nella fascia del pannello */
  notice: ScanNotice | null;
  /** La riga sotto il titolo: "Dal vetro, 2 pagine pronte, la 3ª in corso" */
  detail: string;
  /** "Fatto" sta salvando le pagine in Documenti */
  saving: boolean;
  scan: () => void;
  stop: () => void;
  /** Sposta una pagina al posto `to` della colonna (da 0) */
  move: (page: number, to: number) => void;
  /** "Elimina pagina": la toglie dalla colonna e dal PDF; tolta l'ultima si riparte da capo */
  remove: (page: number) => void;
  /** Le pagine eliminate, finché si può annullare: l'ultima è in fondo */
  removed: readonly RemovedPage[];
  /** Annulla: l'ultima pagina eliminata torna al suo posto, con il ritaglio e la rotazione */
  restore: () => void;
  /** Una ricerca dello scanner è finita: il "non risponde" di prima non vale più */
  searched: () => void;
  /** "Fatto": le pagine della colonna, nel suo ordine e girate come nell'anteprima sul foglio `sheet`, in un PDF solo in Documenti */
  done: (sheet: PageSize | null) => void;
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
  const [notice, setNotice] = useState<ScanNotice | null>(null);
  const [saving, setSaving] = useState(false);
  // Il PDF appena salvato che si sta riaprendo, con il suo file (vedi `done`)
  const [reopening, setReopening] = useState<{ entry: ArchiveEntry; file: File } | null>(null);
  const [removed, setRemoved] = useState<readonly RemovedPage[]>(NONE_REMOVED);
  // Le pagine lette stanno entrando nel documento
  const [arriving, setArriving] = useState(false);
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
    setNotice(null);
    setReopening(null);
    setRemoved(NONE_REMOVED);
    setArriving(false);
    running.current = null;
  }, [on]);
  useEffect(
    () => () => {
      active.current = false;
    },
    [],
  );

  // Finito il tempo per Annulla: eliminata l'unica pagina, se ne va anche il
  // documento. Durante una scansione o "Fatto" il tempo non passa: se non
  // riescono, Annulla c'è ancora
  const waiting = busy || draft.counting || saving || reopening !== null;
  useEffect(() => {
    if (removed.length === 0 || waiting) return;
    const timer = window.setTimeout(() => {
      if (lastOf(removed)?.last) latest.current.draft.clear();
      setRemoved(NONE_REMOVED);
    }, TRASH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [removed, waiting]);

  // Entrate le pagine nuove, quelle eliminate non si rimettono più: l'unica di
  // prima esce davvero dall'elenco. Prima del disegno, che non la mostri
  const { counting, addError } = draft;
  useLayoutEffect(() => {
    if (!arriving || counting) return;
    setArriving(false);
    if (addError) return;
    const top = lastOf(removed);
    if (top?.last) latest.current.draft.toggle(top.page);
    setRemoved(NONE_REMOVED);
  }, [arriving, counting, addError, removed]);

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
    if (!s || working.current || savingRef.current || keptPages(d.list).length >= MAX_SAVED_PAGES) return;
    working.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const { entry, incomplete } = await s.scanTemp(s.settings);
      const read = await readEntry(entry.id);
      if (!active.current) return;
      if (typeof read === "string") return setNotice(noticeOf(read, "rosso"));
      const d = latest.current.draft;
      if (read.files.length > 0) {
        // La prima pagina apre il documento, le altre vanno in fondo alla colonna
        if (d.doc && !d.error) d.add(read.files);
        else d.openArchived(read.files, SCAN_TITLE);
        setArriving(true);
      }
      if (incomplete) setNotice(incompleteScanNotice(incomplete.pages, incomplete.reason));
    } catch (e) {
      // Fermata con "Ferma la scansione": niente da dire
      if (active.current) setNotice(scanErrorNotice(asCommandError(e)));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }, []);

  const stop = useCallback(() => latest.current.scanner?.cancel(), []);

  const done = useCallback(async (sheet: PageSize | null) => {
    const { scanner: s, draft: d } = latest.current;
    const order = keptPages(d.list);
    if (!s || s.phase || working.current || savingRef.current || d.counting || !d.doc || order.length === 0) return;
    if (order.length > MAX_SAVED_PAGES) return setNotice(noticeOf(FULL, "ambra"));
    savingRef.current = true;
    setSaving(true);
    setNotice(null);
    try {
      const saved = await d.pageJpegs({ only: order, turns: d.turns, sheet }).then(
        (jpegs) => latest.current.onSavePages(scanName(new Date()), CROP_DPI, jpegs),
        (e: unknown) => saveFailure(e),
      );
      if (!active.current) return;
      if (typeof saved === "string") return setNotice(noticeOf(saved, "rosso"));
      // Il PDF c'è, senza le pagine eliminate: non si rimettono più
      setRemoved(NONE_REMOVED);
      // Con una pagina eliminata il documento aperto ne ha una più del PDF, e
      // Salva e Condividi la rimetterebbero: si riapre il PDF appena salvato
      if (d.list?.off.size) {
        const read = await readEntry(saved.id);
        if (!active.current) return;
        const file = typeof read === "string" ? undefined : read.files[0];
        if (typeof read !== "string" && file) {
          latest.current.draft.openArchived(read.files, saved.name);
          return setReopening({ entry: saved, file });
        }
        // Non si legge: le pagine sono al sicuro in Documenti, e qui si riparte
        // da capo. Un secondo "Fatto" ne farebbe un doppione
        latest.current.draft.clear();
        return setNotice({ tone: "ambra", title: SAVED_NOT_OPEN, join: ", ", text: `ma non riesco a riaprirla qui. La trovi con il nome «${saved.name}».` });
      }
      latest.current.draft.rename(saved.name);
      latest.current.onSaved(saved);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, []);

  // Il salvataggio finisce quando l'editor ha i file riaperti: chi ascolta li lega alla voce
  const openFile = draft.files[0];
  useEffect(() => {
    if (!reopening || openFile !== reopening.file) return;
    setReopening(null);
    latest.current.onSaved(reopening.entry);
  }, [reopening, openFile]);

  const target = scanner?.target ?? null;
  const hasFeeder = scanner?.settings.source === "feeder" && !!scanner.caps?.adf;
  const feeder = useFeederStatus(target, hasFeeder && phase === null && !busy && !draft.counting);

  if (!scanner) return null;
  const lastRemoved = lastOf(removed);
  const kept = lastRemoved?.last ? [] : keptPages(draft.list);
  const ready = kept.length;
  const inProgress = phase !== null || busy || draft.counting;
  const page = phase?.step === "scanning" || phase?.step === "received" ? phase.page : phase?.step === "starting" ? 1 : scanPage;
  const current = inProgress ? ready + page : null;
  const { settings } = scanner;
  const failed = draft.addError ?? draft.error;
  return {
    settings,
    pages: draft.list && { order: kept, off: NONE_OFF },
    ready,
    current,
    arrived: inProgress && phase?.step !== "starting" && phase?.step !== "scanning",
    durations,
    startedAt: phase?.step === "scanning" ? (phase.at ?? startedAt) : null,
    starting: phase?.step === "starting",
    feeder,
    notice: notice ?? (failed ? noticeOf(failed, "rosso") : null),
    detail: scanModeDetail(settings.source, ready, current),
    saving: saving || reopening !== null,
    scan: () => void scan(),
    stop,
    // Le pagine eliminate restano nell'elenco del documento: il posto si cerca lì
    move: (p, to) => draft.list && draft.move(p, draft.list.order.indexOf(kept[to])),
    remove: (p) => {
      if (saving || !kept.includes(p)) return;
      const last = kept.length === 1;
      // L'unica resta nel documento finché si può annullare: l'elenco non può restare vuoto
      if (!last) draft.toggle(p);
      setRemoved([...removed, { page: p, number: kept.indexOf(p) + 1, last }]);
      // "Sono arrivate N pagine" non è più vero; vuota la colonna, nessun messaggio vale più
      setNotice((n) => (last || n?.resume ? null : n));
    },
    // Mentre "Fatto" salva, le pagine eliminate sono fuori dal PDF: niente Annulla
    removed: saving || reopening ? NONE_REMOVED : removed,
    restore: () => {
      if (!lastRemoved || saving) return;
      if (!lastRemoved.last) draft.toggle(lastRemoved.page);
      setRemoved(removed.slice(0, -1));
    },
    searched: () => setNotice((n) => (n?.search ? null : n)),
    done: (sheet) => void done(sheet),
  };
}

const NONE_OFF: ReadonlySet<number> = new Set();
const NONE_REMOVED: readonly RemovedPage[] = [];

/** L'ultima pagina eliminata: la prima che Annulla rimette */
export const lastOf = (removed: readonly RemovedPage[]): RemovedPage | undefined => removed[removed.length - 1];

/** Le pagine della colonna, nel suo ordine, senza quelle eliminate */
const keptPages = (list: PageList | null) => (list ? chosenPages(list) : []);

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
  sheet,
  blocked,
}: {
  scanner: ScannerState;
  session: ScanSession;
  /** Il foglio dell'anteprima: le pagine girate si salvano come si vedono lì */
  sheet: PageSize | null;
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
  // Non trovato: vale finché una ricerca non riesce, anche mentre se ne fa un'altra
  const [notFound, setNotFound] = useState<CommandError | null>(null);
  const { finding, loadError } = scanner;
  useEffect(() => {
    if (!finding) setNotFound(loadError);
  }, [finding, loadError]);
  const lost = inProgress ? null : notFound;
  const qualities = qualityOptions(input);

  // Un problema alla volta: perché ora non si scansiona, un errore, lo scanner che non si trova
  const notice =
    (!inProgress && blocked ? noticeOf(blocked, "ambra") : null) ??
    // Un errore di "Fatto" si vede anche con lo scanner perso; "non risponde" lascia il posto a "non lo trovo"
    (session.notice?.search && lost ? null : session.notice) ??
    (lost && noticeOf(withCause("Non trovo lo scanner", lost.message), "rosso"));
  const search = !blocked && (!!lost || !!session.notice?.search);
  // Senza problemi, sopra i pulsanti cosa fare adesso. Prima della prima
  // pagina lo dice il disegno al centro (ScanStage)
  const hint =
    notice || inProgress
      ? null
      : saving
        ? "Salvo le pagine in un PDF in Documenti…"
        : full
          ? FULL
          : !target && scanner.finding
            ? "Cerco lo scanner della stampante…"
            : ready === 0
              ? null
              : settings.source === "feeder"
                ? feederHint(session.feeder)
                : NEXT_GLASS;

  const off = !target || !!blocked || !!lost;
  const rowsOff = inProgress || !!lost;
  const resume = !!session.notice?.resume && settings.source === "feeder";

  // Eliminata l'unica pagina, il pulsante premuto non c'è più: il fuoco va su Scansiona
  const scanButton = useRef<HTMLButtonElement>(null);
  const emptied = !!lastOf(session.removed)?.last;
  useEffect(() => {
    if (emptied) scanButton.current?.focus({ preventScroll: true });
  }, [emptied]);

  return (
    <aside aria-labelledby={titleId} className={panel}>
      <h3 id={titleId} className={css({ srOnly: true })}>
        Scansiona più pagine
      </h3>
      <div className={content}>
        <div className={rows}>
          <Row label="Da dove">
            <Segmented
              inline
              hideLabel
              label="Da dove"
              value={settings.source}
              onChange={(source) => scanner.change({ source })}
              disabled={rowsOff}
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
          </Row>
          <Row label="Colore">
            <Segmented
              inline
              hideLabel
              label="Colore"
              value={settings.color}
              onChange={(color) => scanner.change({ color })}
              disabled={rowsOff}
              options={[
                { value: "color", label: "A colori", disabled: !supportsColor(input, "color") },
                { value: "gray", label: "Grigi", disabled: !supportsColor(input, "gray") },
              ]}
            />
          </Row>
          <Row label="Qualità" help={qualities.find((q) => q.dpi === settings.resolution)?.label} last>
            <Segmented
              inline
              hideLabel
              label="Qualità"
              value={settings.resolution}
              onChange={(resolution) => scanner.change({ resolution })}
              disabled={rowsOff}
              options={qualities.map((o) => ({ value: o.dpi, label: o.name, title: o.label }))}
            />
          </Row>
        </div>
        {notice && (
          <div className={noticeBox}>
            <Band
              // Una fascia nuova si annuncia di nuovo
              key={notice.title + notice.text}
              roomy
              announce
              tone={notice.tone}
              title={
                <>
                  {notice.title}
                  <span className={css({ srOnly: true })}>{notice.join}</span>
                </>
              }
              text={notice.text && <Capital>{notice.text}</Capital>}
              primary={
                search
                  ? { label: "Cerca di nuovo lo scanner", busy: finding, onClick: () => void scanner.reload().then(session.searched) }
                  : null
              }
            />
          </div>
        )}
      </div>

      <div className={footer}>
        {hint && (
          <p role="status" data-selectable className={css({ m: 0, fontSize: "13px", color: "muted" })}>
            {hint}
          </p>
        )}
        {/* Un pulsante solo che cambia: chi usa la tastiera non perde il fuoco quando la pagina
            parte e arriva. Un gesto fa una cosa sola: vedi onceAGesture e noRepeat */}
        {inProgress ? (
          <button
            type="button"
            className={stopButton}
            onClick={onceAGesture(session.stop)}
            onKeyDown={noRepeat}
            disabled={!scanner.phase || scanner.phase.step === "saving" || scanner.cancelling}
          >
            Ferma la scansione
          </button>
        ) : (
          <button
            ref={scanButton}
            type="button"
            className={ready === 0 ? primaryBig : anotherButton}
            onClick={onceAGesture(session.scan)}
            onKeyDown={noRepeat}
            disabled={off || saving || full}
            title={blocked ?? (full ? FULL : undefined)}
          >
            {ready > 0 && !resume ? <Plus size={16} strokeWidth={2} aria-hidden="true" /> : <ScanLine size={16} strokeWidth={2} aria-hidden="true" />}
            {ready === 0 ? "Scansiona" : resume ? "Continua dall'alimentatore" : "Un'altra pagina"}
          </button>
        )}
        {ready > 0 && !inProgress && (
          <button type="button" className={primaryBig} onClick={() => session.done(sheet)} disabled={saving}>
            <Check size={16} strokeWidth={2} aria-hidden="true" />
            {`Fatto: ${plural(ready, "pagina", "pagine")} in un PDF`}
          </button>
        )}
      </div>
    </aside>
  );
}

/** Il testo che continua il titolo ("…: la scansione può partire"), con la maiuscola solo a schermo */
function Capital({ children }: { children: string }) {
  return (
    <>
      <span className={css({ textTransform: "uppercase" })}>{children.charAt(0)}</span>
      {children.slice(1)}
    </>
  );
}

/**
 * Il centro dell'editor in modalità scansione, senza pagine o con una
 * scansione in corso: il vetro (o l'alimentatore) disegnato con cosa fare, o
 * la pagina che si riempie fin dov'è arrivata la linea, con i secondi che mancano.
 */
export function ScanStage({ session }: { session: ScanSession }) {
  const estimate = useEstimate(session.durations, session.startedAt);
  const { current, settings } = session;
  if (current === null) {
    const feeder = settings.source === "feeder";
    return (
      <section aria-label="Anteprima" className={stage}>
        <div className={stageCenter}>
          <div className={css({ display: "flex", flexDirection: "column", alignItems: "center", gap: "22px" })}>
            {feeder ? <FeederDrawing /> : <GlassDrawing />}
            <p role="status" className={css({ m: 0, maxW: "40ch", textAlign: "center", color: "muted" })}>
              {feeder ? feederHint(session.feeder) : GLASS_HINT}
            </p>
          </div>
        </div>
        {/* Il piede vuoto: il disegno sta all'altezza della pagina che arriverà */}
        <div />
      </section>
    );
  }
  return (
    <section aria-label="Anteprima" className={stage}>
      <b className={css({ fontWeight: "bold" })}>Scansiono la pagina {current}</b>
      <div className={stageCenter}>
        <ArrivingPage page={current} percent={session.arrived ? 100 : (estimate?.percent ?? null)} />
      </div>
      <div className={css({ alignSelf: "stretch", flexShrink: 0, fontSize: "13px", color: "muted", fontVariantNumeric: "tabular-nums" })}>
        {estimate
          ? `Circa ${plural(estimate.seconds, "secondo", "secondi")}`
          : session.starting
            ? progressText({ step: "starting" })
            : "\u00a0"}
      </div>
    </section>
  );
}

/**
 * La pagina che arriva: bianca fin dove lo scanner ha letto, con la linea di
 * luce lì. Senza stima (`percent` null, la prima pagina) la linea va e viene.
 */
function ArrivingPage({ page, percent }: { page: number; percent: number | null }) {
  const light = <div data-scan-light className={css({ h: "3px", bg: "scan.light", boxShadow: "scanBeam" })} />;
  return (
    <div
      role="progressbar"
      aria-label={`Pagina ${page}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
      className={css({ position: "relative", h: "min(424px, 100%)", aspectRatio: "300 / 424", bg: "scan.waiting", borderRadius: "sheet", boxShadow: "deskSheet" })}
    >
      <div className={css({ position: "absolute", inset: "0 0 auto 0", bg: "paper", borderRadius: "sheet" })} style={{ height: `${percent ?? 0}%` }} />
      {percent === null ? (
        <div className={cx(sweep, beam)}>{light}</div>
      ) : (
        percent < 100 && (
          <div className={beam} style={{ top: `${percent}%` }}>
            {light}
          </div>
        )
      )}
    </div>
  );
}

/** Le righe del foglio disegnato sul vetro, sotto il titolo */
const LINES = [100, 94, 97, 70, 100, 90, 96, 60, 100, 92, 95, 48];

/** Lo scanner aperto (cp/scansione.html): il foglio sul vetro, nell'angolo con la freccia */
function GlassDrawing() {
  return (
    <div data-scan-glass aria-hidden="true" className={cx(scannerBody, css({ p: "16px", boxShadow: "inset 0 0 0 6px {colors.scanner.rim}" }))}>
      <div className={css({ position: "relative", h: "100%", borderRadius: "4px", backgroundImage: "token(gradients.scannerGlass)" })}>
        <div
          className={css({
            position: "absolute",
            left: 0,
            top: 0,
            w: "186px",
            h: "250px",
            p: "20px 18px",
            opacity: 0.95,
            bg: "paper",
            borderRadius: "sheet",
            boxShadow: "deskSheet",
          })}
        >
          <div data-drawn className={css({ display: "flex", flexDirection: "column", gap: "11px" })}>
            <span className={css({ display: "block", h: "10px", w: "55%", bg: "sketch.heading", borderRadius: "1px", mb: "6px" })} />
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

/** Lo scanner chiuso con l'alimentatore: il vassoio in alto e la fessura, come nel foglio Fotocopia */
function FeederDrawing() {
  return (
    <div aria-hidden="true" className={cx(scannerBody, css({ position: "relative", display: "grid", placeItems: "center" }))}>
      <div className={css({ position: "absolute", top: "-36px", left: "100px", right: "100px", h: "110px", borderRadius: "8px 8px 0 0", bg: "scanner.rim" })} />
      <div className={css({ position: "relative", w: "210px", h: "28px", borderRadius: "4px", bg: "scanner.slot" })} />
    </div>
  );
}

const sweep = css({
  bottom: 0,
  animation: "scanSweep 2.4s ease-in-out infinite alternate",
  "@media (prefers-reduced-motion: reduce)": { animation: "none", transform: "translateY(50%)" },
});

/** La riga di luce sulla miniatura della pagina in corso (PageStrip): scorre con transform, e non sposta il layout */
export function Sweep() {
  return (
    <div aria-hidden="true" className={cx(sweep, css({ position: "absolute", top: 0, left: 0, right: 0, pointerEvents: "none" }))}>
      <div className={css({ h: "3px", bg: "primary", boxShadow: "scanLight" })} />
    </div>
  );
}

// La linea sporge di 10 px dai lati del foglio
const beam = css({ position: "absolute", top: 0, left: "-10px", right: "-10px", pointerEvents: "none" });

// La colonna dell'anteprima, con gli spazi di Preview: 14 px sopra, 20 ai lati, 12 sotto
const stage = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "12px",
  minW: 0,
  minH: 0,
  pt: "14px",
  px: "20px",
  pb: "12px",
  overflow: "hidden",
  bg: "zone",
  fontSize: "15px",
  lineHeight: 1.4,
});
const stageCenter = css({ flex: 1, minH: 0, alignSelf: "stretch", display: "flex", alignItems: "center", justifyContent: "center" });
const scannerBody = css({ w: "420px", maxW: "100%", h: "300px", borderRadius: "14px", bg: "scanner.body" });

const panel = css({
  display: "flex",
  flexDirection: "column",
  minH: 0,
  bg: "card",
  borderLeft: "1px solid {colors.divider}",
  fontSize: "15px",
  lineHeight: 1.4,
});
const content = css({ flex: 1, minH: 0, overflowY: "auto", display: "flex", flexDirection: "column", pt: "12px", px: "18px" });
// Sotto l'ultima riga niente filo (`last` di Row da solo non lo toglie)
const rows = css({ "& > :last-child": { borderBottomWidth: 0 } });
// Nel pannello il testo della fascia sta accanto all'icona, e solo il pulsante va a capo
const noticeBox = css({ mt: "12px", pb: "12px", "& [data-band] > svg + div": { flexBasis: "180px" }, "& [data-part=text]": { color: "scan.bandText" } });
const footer = css({
  flexShrink: 0,
  display: "flex",
  flexDirection: "column",
  gap: "8px",
  pt: "14px",
  px: "18px",
  pb: "16px",
  borderTop: "1px solid {colors.divider}",
  bg: "editor.receipt",
});

const primaryBig = css(buttonPrimaryRaw, { minH: "46px" });
const smallRaw = css.raw({ minH: "38px", px: "16px", fontSize: "14px" });
const anotherButton = css(buttonSecondaryRaw, smallRaw);
const stopButton = css(buttonDangerRaw, smallRaw);
