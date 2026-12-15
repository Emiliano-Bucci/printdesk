// Legge lo stato della stampante e lo tiene aggiornato da solo.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  asCommandError,
  discoverPrinters,
  endpointKey,
  endpointOf,
  printerStatus,
  sameEndpoint,
  type CommandError,
  type PrinterStatus,
} from "../api";
import { loadLastStatus, normalizeUuid, saveLastStatus, savePrinter, type SavedPrinter } from "./storage";
import { usePoll } from "./usePoll";

// Nelle prove e2e il tempo scorre dieci volte più in fretta
const TIME = import.meta.env.DEV && import.meta.env.MODE === "e2e" ? 0.1 : 1;
/** Ogni quanto rileggere lo stato quando la stampante risponde: il suo server ha pochi posti */
const POLL_OK_MS = 10_000 * TIME;
/** …durante una stampa (che legge già lo stato del lavoro ogni 2 s) o una scansione */
const POLL_BUSY_MS = 10_000 * TIME;
/** …e quando non risponde */
const POLL_ERROR_MS = 10_000 * TIME;
/** …con la finestra visibile ma in secondo piano (di fianco a un'altra app) */
const POLL_UNFOCUSED_MS = 60_000 * TIME;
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

  const failures = useRef(0);
  // Il risparmio energetico che si sa: dall'ultima lettura o dallo stato
  // salvato. Solo qui un "ancora da leggere" diventa quello che si sapeva
  const powerSave = useRef<boolean | null>(lastGood?.powerSave ?? null);
  // Una richiesta che finisce dopo lo smontaggio non deve toccare lo stato
  const alive = useRef(true);
  const lastRediscover = useRef(0);
  const printerRef = useRef(printer);
  printerRef.current = printer;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  // Durante una stampa o una scansione la destinazione non cambia: il lavoro si ferma, non si sposta
  const tryRediscover = useCallback(async () => {
    const wanted = printerRef.current.uuid;
    if (!wanted || busyRef.current || Date.now() - lastRediscover.current < REDISCOVER_EVERY_MS) return;
    lastRediscover.current = Date.now();
    try {
      const found = await discoverPrinters(3000);
      if (!alive.current || busyRef.current) return;
      const same = found.find((f) => normalizeUuid(f.uuid) === wanted);
      const target = same && endpointOf(same);
      if (target && !sameEndpoint(target, printerRef.current.target)) {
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

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Riparte da capo quando cambia l'indirizzo (prima del giro qui sotto, che
  // con `key` riparte anche lui)
  const key = endpointKey(printer.target);
  useEffect(() => {
    failures.current = 0;
    // Un'altra stampante parte con lo stato salvato suo (App lo cancella)
    powerSave.current = loadLastStatus()?.powerSave ?? null;
    setMoved(null);
    setStatus(null);
    setError(null);
  }, [key]);

  // Con `key` fra le dipendenze un indirizzo nuovo fa ripartire il giro
  const read = useCallback(async (manual: boolean) => {
    if (manual) setRefreshing(true);
    let next = busyRef.current ? POLL_BUSY_MS : POLL_OK_MS;
    try {
      const fresh = await printerStatus(printerRef.current.target, manual);
      if (!alive.current) return next;
      // Ancora da leggere (null, all'avvio) non vuol dire "no": resta quello
      // che si sapeva, così l'etichetta non sparisce per tornare poco dopo
      const s = fresh.powerSave === null ? { ...fresh, powerSave: powerSave.current } : fresh;
      powerSave.current = s.powerSave;
      failures.current = 0;
      setStatus(s);
      setLastGood(s);
      setError(null);
      saveLastStatus(s);
    } catch (e) {
      next = POLL_ERROR_MS;
      if (!alive.current) return next;
      failures.current += 1;
      setStatus(null);
      const err = asCommandError(e);
      setError(err);
      // La stampa bloccata non va sollecitata: si torna quando l'app riprova
      next = Math.max(POLL_ERROR_MS, err.retryInMs ?? 0);
      // Bloccata vuol dire accesa e allo stesso indirizzo: niente da ritrovare
      if (failures.current >= REDISCOVER_AFTER && err.kind !== "stalled") void tryRediscover();
    } finally {
      if (alive.current) setRefreshing(false);
    }
    // Visibile ma in secondo piano (di fianco a un'altra app): di rado
    if (!document.hasFocus()) next = Math.max(next, POLL_UNFOCUSED_MS);
    return next;
  }, [key, tryRediscover]);
  const poll = usePoll(read, POLL_OK_MS, true, RECHECK_ON_FOCUS_MS);

  return {
    status,
    lastGood,
    error,
    loading: !status && !error,
    refreshing,
    refresh: () => poll(true),
    // Una proposta arrivata prima della stampa o della scansione non si mostra durante
    moved: busy ? null : moved,
    acceptMove,
    dismissMove,
  };
}
