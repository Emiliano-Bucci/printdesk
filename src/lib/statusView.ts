// Lo stato della stampante in parole, uguale su ogni pagina: lo mostrano il
// blocco di stato in fondo alla barra laterale e la pillola al centro della
// barra del titolo. Mette insieme la stampa in corso, la scansione in corso,
// la fotocopia, la manutenzione e l'ultima lettura dello stato.
import type { MaintenanceCommand } from "../api";
import { blockingAlerts, describe, formatContact, shortContact, type Alert, type Description, type Ink } from "./describe";
import { maintenanceProgress, minutesLeft } from "./maintenanceTime";
import { isRunning, type RunState } from "./printRun";
import { progressText, type ScanPhase } from "./scan";
import type { PrinterStatusState } from "./usePrinterStatus";
import { haltFor, JOB_STOPPED, STALLED, UNREACHABLE } from "./halt";
import { pausedAt, sheetText, waitText } from "./runText";

/**
 * Il colore del pallino della pillola (tavola Sistema): verde pronta, verde pino
 * un lavoro in corso, ambra da fare o da guardare, rosso un blocco, grigio a
 * riposo o senza risposta
 */
export type PillTone = "ok" | "busy" | "warn" | "block" | "idle";

/** Le parole della pillola: "Pronta · A4 nel vassoio", senza punto finale */
export interface PillView {
  word: string;
  detail: string;
  tone: PillTone;
  /** Il nome del file prima del dettaglio: si accorcia solo lui, il dettaglio resta intero */
  file?: string;
  /** Quale stampante, quando se ne conosce più di una o ha un nome suo: si accorcia come il file */
  printer?: string;
}

/** La stampa in corso nel riquadro della pillola */
export interface PillJob {
  name: string;
  /** "Foglio 1 di 3, circa 1 minuto", "Copia 1 di 2", "Preparo le pagine" */
  text: string;
  /** "Apri" riporta all'editor sui passi della stampa (non per la fotocopia) */
  open: boolean;
}

export interface StatusView {
  /** "Pronta", "In stampa", "Serve carta"… */
  word: string;
  /**
   * La parola della barra stretta (l'editor), quando è un'altra: durante una
   * scansione "Scansione in corso", che dice cosa fa lo scanner accanto al
   * pannello che la mostra. Assente: la stessa `word`
   */
  railWord?: string;
  detail: string;
  /** Rotella accanto alla parola: stampa o scansione che va avanti */
  busy: boolean;
  /** "Ferma" accanto alla parola: la stampante si è fermata */
  stopped: boolean;
  /** "Risparmio energetico": solo da ferma, mai durante un lavoro */
  powerSave: boolean;
  /** Qualcosa da fare o che non va: la parola cambia colore (ma lo dice sempre a parole) */
  alert: boolean;
  inks: Ink[];
  /** Livelli dell'ultimo contatto, non di adesso: più tenui */
  stale: boolean;
  /**
   * La stampante non risponde, o risponde ma non stampa: la Scrivania mostra
   * la sua scheda corta da qui, così dice la stessa cosa del blocco
   */
  silent: "unreachable" | "stalled" | null;
  /** La pillola della barra del titolo */
  pill: PillView;
  /** Avanzamento della stampa o della manutenzione in corso, da 0 a 1; null senza */
  progress: number | null;
  /** La stampa in corso, per il riquadro della pillola */
  job: PillJob | null;
  /**
   * La stampa di un file ferma da un blocco: il file e il foglio da cui
   * riparte (la fascia della Scrivania lo dice). Assente senza blocco
   */
  paused?: { name: string; sheet: number } | null;
}

/** `moved`: ritrovata a un altro indirizzo, la pillola dice che non risponde a quello vecchio */
type Shown = Pick<PrinterStatusState, "status" | "lastGood" | "error"> & Partial<Pick<PrinterStatusState, "moved">>;

/** Lavori dell'app che la pillola racconta, oltre a stampa e scansione */
export interface Activity {
  /** La scansione in corso è quella di una fotocopia */
  copyScan?: boolean;
  /** Il comando di manutenzione su cui la stampante sta lavorando */
  maintenance?: MaintenanceCommand | null;
  /**
   * Da quando a quando la tiene occupata (`now` è l'ora di adesso): la pillola
   * dice «al massimo 3 minuti» con la barra. Assente: «dura qualche minuto»
   */
  maintenanceTime?: { since: number; until: number; now: number } | null;
}

/** Le parole della pillola, e del titolo della pagina Stampante, mentre la stampante fa la manutenzione */
export const MAINTENANCE_WORD: Record<MaintenanceCommand, string> = {
  clean: "Pulisce le testine",
  align: "Allinea le cartucce",
  "test-page": "Stampa la prova",
};

/** Le parole di oggi senza il punto finale */
const bare = (s: string) => s.replace(/\.$/, "");
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Nero" → "nero", "Tricromia" → "colore" */
const inkName = (ink: Ink) => (ink.kind === "black" ? "nero" : ink.kind === "color" ? "colore" : ink.label);

/**
 * Quanto ci mette un foglio, a occhio: la OfficeJet fa 8 pagine al minuto in
 * nero e meno a colori, più l'invio di ogni foglio. Una stima, mai precisa
 */
const SHEET_SECONDS = 20;

/** "circa 1 minuto", "circa 3 minuti": i fogli che mancano, quello in corso compreso */
export function timeLeft(sheets: number): string {
  const minutes = Math.max(1, Math.round((Math.max(sheets, 1) * SHEET_SECONDS) / 60));
  return `circa ${minutes} ${minutes === 1 ? "minuto" : "minuti"}`;
}

/** Il foglio in lavorazione, contato da 1 su tutti i fogli della stampa */
function sheetNumber(rs: RunState): number {
  const n = rs.phase === "sending" ? rs.sent + 1 : rs.sent;
  return Math.min(Math.max(n, 1), Math.max(rs.total, 1));
}

/**
 * La pillola fuori dall'editor: con una stampa ferma da un blocco dice il file
 * e il foglio da cui riparte, «relazione.pdf in pausa al foglio 2» (tavola
 * cp/scrivania-cartafinita). Nell'editor resta `view.pill`, accanto ai passi
 * della stampa che dicono già la pagina.
 */
export function pagePill(view: StatusView): PillView {
  if (!view.paused) return view.pill;
  // «In pausa» può essere già la parola della pillola: non si ripete
  const sheet = `al foglio ${view.paused.sheet}`;
  return { ...view.pill, file: view.paused.name, detail: view.pill.word === "In pausa" ? sheet : `in pausa ${sheet}` };
}

/** La pillola che dice anche quale stampante; durante un lavoro dice il lavoro */
export const namedPill = (pill: PillView, printer: string | undefined): PillView => (printer && !pill.file && pill.tone !== "busy" ? { ...pill, printer } : pill);

/**
 * La parola di un blocco nella pillola: il titolo dell'avviso, tranne le
 * cartucce, che hanno parole corte perché nell'editor la pillola è stretta
 */
function blockWord(alert: Alert, inks: Ink[]): string {
  if (alert.id === "paper") return "Serve carta";
  if (alert.id === "cartridge") return "Manca una cartuccia";
  if (alert.id === "empty") {
    const empties = inks.filter((i) => i.kind !== "other" && i.level !== null && i.level <= 0);
    if (empties.length > 1) return "Cartucce finite";
    const empty = empties[0]?.kind;
    return empty === "color" ? "Colore finito" : empty === "black" ? "Nero finito" : "Cartuccia finita";
  }
  return alert.title;
}

/** La pillola da ferma, dall'ultima lettura dello stato */
function idlePill(d: Description, powerSave: boolean): PillView {
  const blocking = blockingAlerts(d);
  if (blocking.some((a) => a.id === "paper")) return { word: "Serve carta", detail: `metti fogli ${d.media}`, tone: "block" };
  if (blocking.length > 0) {
    return { word: blockWord(blocking[0], d.inks), detail: d.stopped ? "la stampa è ferma" : "prima di stampare", tone: "block" };
  }
  if (d.word === "In stampa.") return { word: "In stampa", detail: "sta stampando", tone: "busy" };
  if (d.word === "In pausa.") return { word: "In pausa", detail: "la stampante si è fermata", tone: "block" };
  if (powerSave) return { word: "A riposo", detail: "si sveglia da sola", tone: "idle" };
  if (d.alerts.some((a) => a.id === "low-ink")) {
    const low = d.inks.filter((i) => i.low);
    const detail = low.length > 0 ? low.map((i) => `${inkName(i)} al ${i.level}%`).join(", ") : "inchiostro in esaurimento";
    return { word: "Pronta", detail, tone: "warn" };
  }
  return { word: "Pronta", detail: `${d.media} nel vassoio`, tone: "ok" };
}

/** "pagina 2", "preparo lo scanner": la scansione in poche parole */
function scanDetail(phase: ScanPhase): string {
  switch (phase.step) {
    case "starting":
      return "preparo lo scanner";
    case "scanning":
    case "received":
      return `pagina ${phase.page}`;
    case "saving":
      return "salvo le pagine";
  }
}

export function statusView(
  state: Shown,
  run: { state: RunState | null; fileName: string; copy?: boolean },
  phase: ScanPhase | null,
  activity: Activity = {},
): StatusView {
  const { status, lastGood, error } = state;
  const silent = !status && !!error;
  const d = status ? describe(status) : lastGood ? describe(lastGood) : null;
  const base = {
    busy: false,
    stopped: false,
    powerSave: false,
    alert: false,
    inks: d?.inks ?? [],
    stale: silent,
    silent: null,
    progress: null,
    job: null,
  };

  const rs = run.state;
  if (rs && isRunning(rs)) {
    const fileName = run.fileName;
    // Mentre si girano i fogli il vassoio è vuoto apposta: niente avvisi della carta
    const halt = rs.phase !== "turn" ? haltFor(rs, status, error) : undefined;
    if (halt) {
      const word =
        halt === UNREACHABLE
          ? "Non risponde"
          : halt === STALLED
            ? "Non stampa"
            : halt === JOB_STOPPED
              ? "In pausa"
              : bare(d?.word ?? "In pausa");
      // L'avviso della stampante dice cosa la ferma ("Carta inceppata")
      const cause = halt !== UNREACHABLE && halt !== STALLED && d ? blockingAlerts(d)[0] : undefined;
      const pillWord = cause && d ? blockWord(cause, d.inks) : word;
      // La stampa di un file: il foglio da cui riparte (fascia e pillola della Scrivania)
      const paused = !run.copy && rs.current ? { name: fileName, sheet: sheetNumber(rs) } : null;
      return {
        ...base,
        word,
        detail: `${fileName} · ${pausedAt(rs)}.`,
        stopped: halt !== UNREACHABLE && halt !== STALLED,
        alert: true,
        silent: halt === UNREACHABLE ? "unreachable" : halt === STALLED ? "stalled" : null,
        // «Serve carta · relazione.pdf in pausa» (cp/editor-pausa.html): il foglio lo dice il pannello. Una copia non ha un file
        pill: {
          word: pillWord,
          ...(run.copy ? { detail: pausedAt(rs) } : { file: fileName, detail: pillWord === "In pausa" ? `al foglio ${sheetNumber(rs)}` : "in pausa" }),
          tone: halt === UNREACHABLE ? "idle" : "block",
        },
        job: { name: fileName, text: capital(pausedAt(rs)), open: !run.copy },
        paused,
      };
    }
    if (rs.phase === "turn") {
      return {
        ...base,
        word: "Gira i fogli",
        detail: `${fileName} · fronti stampati, aspetto i fogli girati.`,
        pill: { word: "Gira i fogli", detail: "fronti stampati", tone: "warn" },
        job: { name: fileName, text: "Fronti stampati, aspetto i fogli girati", open: !run.copy },
      };
    }
    const detail =
      rs.phase === "preparing"
        ? `${fileName} · preparo le pagine.`
        : rs.busy
          ? `${waitText(rs.busy)}: riprovo da solo.`
          : `${fileName} · ${sheetText(rs.current, rs)}.`;
    const n = sheetNumber(rs);
    const where = run.copy ? `copia ${rs.current?.copy ?? 1} di ${rs.copies}` : `foglio ${n} di ${rs.total}`;
    const pillDetail = rs.phase === "preparing" ? "preparo le pagine" : rs.busy ? "aspetto la stampante" : where;
    // Nel riquadro, mentre escono i fogli, anche quanto manca: "Foglio 2 di 3, circa 1 minuto"
    const jobText = pillDetail === where && !run.copy ? `${capital(where)}, ${timeLeft(rs.total - n + 1)}` : capital(pillDetail);
    return {
      ...base,
      word: "In stampa",
      detail,
      busy: true,
      pill: { word: run.copy ? "Fotocopia" : `Stampa ${fileName}`, detail: pillDetail, tone: "busy" },
      progress: rs.phase === "preparing" ? 0 : n / Math.max(rs.total, 1),
      job: { name: fileName, text: jobText, open: !run.copy },
    };
  }

  if (phase) {
    return {
      ...base,
      word: "In scansione",
      railWord: "Scansione in corso",
      detail: progressText(phase),
      busy: true,
      pill: activity.copyScan
        ? { word: "Fotocopia", detail: "leggo l'originale", tone: "busy" }
        : { word: "In scansione", detail: scanDetail(phase), tone: "busy" },
    };
  }

  if (silent) {
    const stalled = error.kind === "stalled";
    return {
      ...base,
      word: stalled ? "Non stampa" : "Non risponde",
      silent: stalled ? "stalled" : "unreachable",
      detail: lastGood
        ? `Ultimo contatto ${formatContact(lastGood.checkedAt)}. I livelli sono di quel momento.`
        : "Non riesco a leggere lo stato della stampante.",
      alert: true,
      pill: stalled
        ? { word: "Non stampa", detail: "la stampa non parte", tone: "block" }
        : {
            word: "Non risponde",
            // Ritrovata altrove (cp/scrivania-nuovoindirizzo): la fascia chiede se passare al nuovo
            detail: state.moved ? "all'indirizzo vecchio" : lastGood ? `ultimo contatto ${shortContact(lastGood.checkedAt)}` : "nessuna risposta",
            tone: "idle",
          },
    };
  }

  // Prima lettura in corso: l'ultimo stato salvato, con la parola "Un attimo"
  const shown = status ?? lastGood;
  const waiting: PillView = { word: "Un attimo", detail: "leggo lo stato", tone: "idle" };
  if (!shown || !d) return { ...base, word: "Un attimo", detail: "Leggo lo stato della stampante.", pill: waiting };
  const reading = !status;
  const powerSave = !!shown.powerSave && shown.state === "idle";
  const maintenance = activity.maintenance && !reading ? activity.maintenance : null;
  const time = maintenance ? activity.maintenanceTime : null;
  return {
    ...base,
    progress: time ? maintenanceProgress(time.since, time.until, time.now) : null,
    word: reading ? "Un attimo" : bare(d.word),
    detail: reading ? "Leggo lo stato della stampante." : d.detail,
    // "Ferma" segue lo stato salvato, come gli avvisi della pagina: se comparisse
    // solo dopo la lettura, spingerebbe giù il testo
    stopped: d.stopped,
    powerSave,
    alert: blockingAlerts(d).length > 0,
    pill: reading
      ? waiting
      : maintenance
        ? {
            word: MAINTENANCE_WORD[maintenance],
            detail: time ? `al massimo ${minutesLeft(time.until, time.now)}` : "dura qualche minuto",
            tone: "busy",
          }
        : idlePill(d, powerSave),
  };
}
