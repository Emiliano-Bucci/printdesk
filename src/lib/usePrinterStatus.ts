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

/** Ogni quanto rileggere lo stato quando la stampante risponde */
const POLL_OK_MS = 5_000;
/** …e quando non risponde */
const POLL_ERROR_MS = 10_000;
/** Dopo quanti errori di fila provare a ritrovarla in rete (IP cambiato) */
const REDISCOVER_AFTER = 2;
const REDISCOVER_EVERY_MS = 60_000;

export interface PrinterStatusState {
  status: PrinterStatus | null;
  /** Ultimo stato riuscito, anche se ora non risponde */
  lastGood: PrinterStatus | null;
  error: CommandError | null;
  /** Prima lettura ancora in corso */
  loading: boolean;
  refreshing: boolean;
  refresh: () => void;
}

export function usePrinterStatus(
  printer: SavedPrinter,
  onPrinterMoved: (p: SavedPrinter) => void,
): PrinterStatusState {
  const [status, setStatus] = useState<PrinterStatus | null>(null);
  const [lastGood, setLastGood] = useState<PrinterStatus | null>(() => loadLastStatus());
  const [error, setError] = useState<CommandError | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Una sola richiesta alla volta: il server della stampante ha pochi posti.
  const inFlight = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const failures = useRef(0);
  const lastRediscover = useRef(0);
  const printerRef = useRef(printer);
  printerRef.current = printer;

  const tryRediscover = useCallback(async () => {
    const wanted = normalizeUuid(printerRef.current.uuid);
    if (!wanted || Date.now() - lastRediscover.current < REDISCOVER_EVERY_MS) return;
    lastRediscover.current = Date.now();
    try {
      const found = await discoverPrinters(3000);
      const same = found.find((f) => normalizeUuid(f.uuid) === wanted);
      if (same && same.address !== printerRef.current.target.host) {
        const moved: SavedPrinter = {
          ...printerRef.current,
          target: { host: same.address, port: same.port, path: same.path },
        };
        savePrinter(moved);
        onPrinterMoved(moved);
      }
    } catch {
      // la ricerca è un tentativo in più: se fallisce resta l'errore di prima
    }
  }, [onPrinterMoved]);

  const poll = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    window.clearTimeout(timer.current);
    setRefreshing(true);
    let next = POLL_OK_MS;
    try {
      const s = await printerStatus(printerRef.current.target);
      failures.current = 0;
      setStatus(s);
      setLastGood(s);
      setError(null);
      saveLastStatus(s);
    } catch (e) {
      failures.current += 1;
      setStatus(null);
      setError(asCommandError(e));
      next = POLL_ERROR_MS;
      if (failures.current >= REDISCOVER_AFTER) void tryRediscover();
    } finally {
      inFlight.current = false;
      setRefreshing(false);
      if (document.visibilityState === "visible") {
        timer.current = window.setTimeout(poll, next);
      }
    }
  }, [tryRediscover]);

  // Riparte da capo quando cambia la stampante
  const targetKey = JSON.stringify(printer.target);
  useEffect(() => {
    failures.current = 0;
    setStatus(null);
    setError(null);
    void poll();
    return () => window.clearTimeout(timer.current);
  }, [targetKey, poll]);

  // In secondo piano non interroga la stampante; al ritorno rilegge subito
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void poll();
      else window.clearTimeout(timer.current);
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
    refresh: () => void poll(),
  };
}
