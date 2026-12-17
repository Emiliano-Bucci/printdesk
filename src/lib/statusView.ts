// Lo stato della stampante in parole, uguale su ogni pagina: lo mostra il
// blocco di stato in fondo alla barra laterale. Mette insieme la stampa in
// corso, la scansione in corso e l'ultima lettura dello stato.
import { blockingAlerts, describe, formatContact, type Ink } from "./describe";
import { isRunning, type RunState } from "./printRun";
import { progressText, type ScanPhase } from "./scan";
import type { PrinterStatusState } from "./usePrinterStatus";
import { haltFor, JOB_STOPPED, STALLED, UNREACHABLE } from "./halt";
import { pausedAt, sheetText, waitText } from "./runText";

export interface StatusView {
  /** "Pronta.", "In stampa.", "Serve carta."… */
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
}

type Shown = Pick<PrinterStatusState, "status" | "lastGood" | "error">;

export function statusView(
  state: Shown,
  run: { state: RunState | null; fileName: string },
  phase: ScanPhase | null,
): StatusView {
  const { status, lastGood, error } = state;
  const silent = !status && !!error;
  const d = status ? describe(status) : lastGood ? describe(lastGood) : null;
  const base = { busy: false, stopped: false, powerSave: false, alert: false, inks: d?.inks ?? [], stale: silent, silent: null };

  const rs = run.state;
  if (rs && isRunning(rs)) {
    const fileName = run.fileName;
    // Mentre si girano i fogli il vassoio è vuoto apposta: niente avvisi della carta
    const halt = rs.phase !== "turn" ? haltFor(rs, status, error) : undefined;
    if (halt) {
      const word =
        halt === UNREACHABLE
          ? "Non risponde."
          : halt === STALLED
            ? "Non stampa."
            : halt === JOB_STOPPED
              ? "In pausa."
              : (d?.word ?? "In pausa.");
      return {
        ...base,
        word,
        detail: `${fileName} · ${pausedAt(rs)}.`,
        stopped: halt !== UNREACHABLE && halt !== STALLED,
        alert: true,
        silent: halt === UNREACHABLE ? "unreachable" : halt === STALLED ? "stalled" : null,
      };
    }
    if (rs.phase === "turn") {
      return { ...base, word: "Gira i fogli.", detail: `${fileName} · fronti stampati, aspetto i fogli girati.` };
    }
    const detail =
      rs.phase === "preparing"
        ? `${fileName} · preparo le pagine.`
        : rs.busy
          ? `${waitText(rs.busy)}: riprovo da solo.`
          : `${fileName} · ${sheetText(rs.current, rs)}.`;
    return { ...base, word: "In stampa.", detail, busy: true };
  }

  if (phase) return { ...base, word: "In scansione.", railWord: "Scansione in corso", detail: progressText(phase), busy: true };

  if (silent) {
    return {
      ...base,
      word: error.kind === "stalled" ? "Non stampa." : "Non risponde.",
      silent: error.kind === "stalled" ? "stalled" : "unreachable",
      detail: lastGood
        ? `Ultimo contatto ${formatContact(lastGood.checkedAt)}. I livelli sono di quel momento.`
        : "Non riesco a leggere lo stato della stampante.",
      alert: true,
    };
  }

  // Prima lettura in corso: l'ultimo stato salvato, con la parola "Un attimo."
  const shown = status ?? lastGood;
  if (!shown || !d) return { ...base, word: "Un attimo.", detail: "Leggo lo stato della stampante." };
  const reading = !status;
  return {
    ...base,
    word: reading ? "Un attimo." : d.word,
    detail: reading ? "Leggo lo stato della stampante." : d.detail,
    // "Ferma" segue lo stato salvato, come gli avvisi della pagina: se comparisse
    // solo dopo la lettura, spingerebbe giù il testo
    stopped: d.stopped,
    powerSave: !!shown.powerSave && shown.state === "idle",
    alert: blockingAlerts(d).length > 0,
  };
}
