// Legge lo stato della stampante e lo tiene aggiornato da solo.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  asCommandError,
  discoverPrinters,
  printerStatus,
  type CommandError,
  type PrinterStatus,
} from "../api";
import { loadLastStatus, normalizeUuid, saveLastStatus, savePrinter, type SavedPrinter } from "./storage";

// Nelle prove e2e il tempo scorre dieci volte più in fretta
const TIME = import.meta.env.DEV && import.meta.env.MODE === "e2e" ? 0.1 : 1;
/** Ogni quanto rileggere lo stato quando la stampante risponde */
const POLL_OK_MS = 5_000 * TIME;
/** …durante una stampa (che legge già lo stato del lavoro ogni 2 s) o una scansione */
const POLL_BUSY_MS = 10_000 * TIME;
/** …e quando non risponde */
const POLL_ERROR_MS = 10_000 * TIME;
/** Dopo quanti errori di fila provare a ritrovarla in rete (IP cambiato) */
const REDISCOVER_AFTER = 2;
const REDISCOVER_EVERY_MS = 60_000;
/** Tornando sulla finestra rilegge solo se l'ultimo controllo è più vecchio di così */
const RECHECK_ON_FOCUS_MS = 3_000;

export interface PrinterStatusState {
  status: PrinterStatus | null;
  /** Ultimo stato riuscito, anche se ora non risponde */
  lastGood: PrinterStatus | null;
  error: CommandError | null;
  /** Prima lettura ancora in corso */
  loading: boolean;
  /** Controllo chiesto da un pulsante ancora in corso (quelli automatici non si vedono) */
  refreshing: boolean;
  refresh: () => void;
  /**
   * La stessa stampante ritrovata a un altro indirizzo: si usa solo dopo il sì
   * di chi usa l'app (acceptMove). Mai durante una stampa o una scansione.
   */
  moved: SavedPrinter | null;
  acceptMove: () => void;
  dismissMove: () => void;
}

export function usePrinterStatus(
  printer: SavedPrinter,
  onPrinterMoved: (p: SavedPrinter) => void,
  /**
   * Stampa o scansione in corso: la destinazione non cambia, e la stampante
   * (che ha pochi posti) è già occupata, quindi si rilegge meno spesso
   */
  busy = false,
): PrinterStatusState {
  const [status, setStatus] = useState<PrinterStatus | null>(null);
  const [lastGood, setLastGood] = useState<PrinterStatus | null>(() => loadLastStatus());
  const [error, setError] = useState<CommandError | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [moved, setMoved] = useState<SavedPrinter | null>(null);

  // Una sola richiesta alla volta: il server della stampante ha pochi posti.
  const inFlight = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const failures = useRef(0);
  const lastPollAt = useRef(0);
  // Una richiesta che finisce dopo lo smontaggio non deve far ripartire il giro
  const alive = useRef(true);
  const lastRediscover = useRef(0);
  const printerRef = useRef(printer);
  printerRef.current = printer;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  // Durante una stampa o una scansione la destinazione non cambia: il lavoro si ferma, non si sposta
  const tryRediscover = useCallback(async () => {
    const wanted = normalizeUuid(printerRef.current.uuid);
    if (!wanted || busyRef.current || Date.now() - lastRediscover.current < REDISCOVER_EVERY_MS) return;
    lastRediscover.current = Date.now();
    try {
      const found = await discoverPrinters(3000);
      if (!alive.current || busyRef.current) return;
      const same = found.find((f) => normalizeUuid(f.uuid) === wanted);
      const target = same && { host: same.address, port: same.port, path: same.path };
      if (target && JSON.stringify(target) !== JSON.stringify(printerRef.current.target)) {
        setMoved({ ...printerRef.current, target });
      }
    } catch {
      // la ricerca è un tentativo in più: se fallisce resta l'errore di prima
    }
  }, []);

  const acceptMove = useCallback(() => {
    if (!moved || busyRef.current) return;
    setMoved(null);
    savePrinter(moved);
    onPrinterMoved(moved);
  }, [moved, onPrinterMoved]);
  const dismissMove = useCallback(() => setMoved(null), []);

  const poll = useCallback(async (manual = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    lastPollAt.current = Date.now();
    window.clearTimeout(timer.current);
    if (manual) setRefreshing(true);
    let next = busyRef.current ? POLL_BUSY_MS : POLL_OK_MS;
    try {
      const s = await printerStatus(printerRef.current.target);
      if (!alive.current) return;
      failures.current = 0;
      setStatus(s);
      setLastGood(s);
      setError(null);
      saveLastStatus(s);
    } catch (e) {
      if (!alive.current) return;
      failures.current += 1;
      setStatus(null);
      setError(asCommandError(e));
      next = POLL_ERROR_MS;
      if (failures.current >= REDISCOVER_AFTER) void tryRediscover();
    } finally {
      inFlight.current = false;
      if (alive.current) setRefreshing(false);
      if (alive.current && document.visibilityState === "visible") {
        timer.current = window.setTimeout(poll, next);
      }
    }
  }, [tryRediscover]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      window.clearTimeout(timer.current);
    };
  }, []);

  // Riparte da capo quando cambia la stampante
  const targetKey = JSON.stringify(printer.target);
  useEffect(() => {
    failures.current = 0;
    setMoved(null);
    setStatus(null);
    setError(null);
    void poll();
    return () => window.clearTimeout(timer.current);
  }, [targetKey, poll]);

  // In secondo piano non interroga la stampante; al ritorno rilegge subito.
  // Tornando in primo piano arrivano sia "visibilitychange" sia "focus":
  // basta un controllo, e niente se ne è appena stato fatto uno.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") window.clearTimeout(timer.current);
      else if (Date.now() - lastPollAt.current > RECHECK_ON_FOCUS_MS) void poll();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [poll]);

  return {
    status,
    lastGood,
    error,
    loading: !status && !error,
    refreshing,
    refresh: () => void poll(true),
    // Una proposta arrivata prima della stampa o della scansione non si mostra durante
    moved: busy ? null : moved,
    acceptMove,
    dismissMove,
  };
}
