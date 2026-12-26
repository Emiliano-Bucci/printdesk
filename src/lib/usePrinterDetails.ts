// Dettagli e manutenzione della stampante: li legge mentre la pagina Stampante
// è aperta, e fa partire i comandi (pulizia, allineamento, pagina di prova).
import { useCallback, useEffect, useRef, useState } from "react";
import { asCommandError, printerDetails, runMaintenance, type CommandError, type MaintenanceCommand, type PrinterDetails } from "../api";
import { printerKey, type SavedPrinter } from "./storage";
import { usePoll } from "./usePoll";

// Nelle prove e2e il tempo scorre dieci volte più in fretta
const TIME = import.meta.env.DEV && import.meta.env.MODE === "e2e" ? 0.1 : 1;
/**
 * Ogni quanto richiedere i dettagli: maintenance.rs li tiene dieci minuti e
 * risponde da lì, quindi alla stampante arriva molto meno
 */
const DETAILS_MS = 60_000 * TIME;

export interface MaintenanceRun {
  command: MaintenanceCommand;
  /**
   * running: partito, la stampante lavora fino a `until`; unsure: senza
   * risposta, forse partito (la stampante resta prenotata fino a `until`);
   * done: il tempo è passato (con `error` se veniva da unsure); failed: non
   * è partito (`error`)
   */
  phase: "running" | "unsure" | "done" | "failed";
  /** Quando è partito: con `until` dà l'avanzamento della barra nella riga */
  since: number;
  until: number;
  error: CommandError | null;
}

export interface PrinterDetailsState {
  details: PrinterDetails | null;
  /** L'ultima lettura non è riuscita (restano i dettagli di prima, se ci sono) */
  failed: boolean;
  /** Rilegge subito, anche quello che maintenance.rs tiene da parte */
  refresh: () => void;
  /** L'ultimo comando chiesto, finché non lo si chiude */
  run: MaintenanceRun | null;
  /** Il comando che sta partendo (la richiesta non ha ancora risposto) */
  starting: MaintenanceCommand | null;
  start: (command: MaintenanceCommand) => void;
  dismiss: () => void;
}

export function usePrinterDetails(printer: SavedPrinter, active: boolean): PrinterDetailsState {
  const [details, setDetails] = useState<PrinterDetails | null>(null);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState<MaintenanceRun | null>(null);
  const [starting, setStarting] = useState<MaintenanceCommand | null>(null);
  // Un'altra stampante: i suoi dettagli sono da leggere, e la manutenzione di prima non è sua
  const id = printerKey(printer);
  const [shownFor, setShownFor] = useState(id);
  if (shownFor !== id) {
    setShownFor(id);
    setDetails(null);
    setFailed(false);
    setRun(null);
    setStarting(null);
  }
  const idRef = useRef(id);
  idRef.current = id;
  const alive = useRef(true);
  // Lo stato arriva al render dopo: due clic nello stesso giro manderebbero due comandi
  const startingRef = useRef<string | null>(null);
  const targetRef = useRef(printer.target);
  targetRef.current = printer.target;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Con `id` fra le dipendenze un'altra stampante fa ripartire il giro
  const read = useCallback(async (manual: boolean) => {
    const current = () => alive.current && idRef.current === id;
    try {
      const d = await printerDetails(targetRef.current, manual);
      if (current()) {
        setDetails(d);
        setFailed(false);
      }
    } catch (e) {
      // Restano i dettagli di prima; maintenance.rs dice quando riprovare
      if (current()) setFailed(true);
      const err = asCommandError(e);
      if (err.retryInMs) return Math.max(err.retryInMs, DETAILS_MS);
    }
  }, [id]);
  const poll = usePoll(read, DETAILS_MS, active);

  const start = useCallback(
    async (command: MaintenanceCommand) => {
      if (startingRef.current === id) return;
      startingRef.current = id;
      setStarting(command);
      const current = () => alive.current && idRef.current === id;
      try {
        const busyMs = await runMaintenance(targetRef.current, command);
        const now = Date.now();
        if (current()) setRun({ command, phase: "running", since: now, until: now + busyMs, error: null });
      } catch (e) {
        if (!current()) return;
        const err = asCommandError(e);
        setRun(
          err.kind === "unsure"
            ? { command, phase: "unsure", since: Date.now(), until: Date.now() + (err.retryInMs ?? 0), error: err }
            : { command, phase: "failed", since: 0, until: 0, error: err },
        );
      } finally {
        if (startingRef.current === id) startingRef.current = null;
        if (current()) setStarting(null);
      }
    },
    [id],
  );

  // Passato il tempo del comando, la stampante torna libera
  const until = run && (run.phase === "running" || run.phase === "unsure") ? run.until : null;
  useEffect(() => {
    if (until === null) return;
    const t = window.setTimeout(
      () => setRun((r) => (r && r.until === until ? { ...r, phase: "done" } : r)),
      Math.max(0, until - Date.now()),
    );
    return () => window.clearTimeout(t);
  }, [until]);

  return {
    details,
    failed,
    refresh: () => poll(true),
    run,
    starting,
    start: (command) => void start(command),
    dismiss: () => setRun(null),
  };
}
