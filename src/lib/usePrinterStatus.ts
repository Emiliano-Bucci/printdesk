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
  type FoundPrinter,
  type PrinterStatus,
} from "../api";
import { loadLastStatus, normalizeUuid, printerKey, saveLastStatus, type SavedPrinter } from "./storage";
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

/**
 * Allo stesso indirizzo risponde un'altra stampante: da un'altra persona lo
 * stesso 192.168.1.20 può essere di chiunque. Senza un uuid non si può dire.
 */
export function isStranger(printer: SavedPrinter, status: PrinterStatus): boolean {
  const answered = normalizeUuid(status.uuid);
  return printer.uuid !== null && answered !== null && answered !== printer.uuid;
}
/** Per l'app è come se non rispondesse: la sua stampante lì non c'è */
export const STRANGER: CommandError = { kind: "unreachable", message: "A questo indirizzo c'è un'altra stampante." };

const NOBODY: readonly FoundPrinter[] = [];

export interface PrinterStatusState {
  status: PrinterStatus | null;
  /** Al suo indirizzo risponde un'altra stampante (vale come non risponde) */
  stranger?: boolean;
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
  /** Le stampanti viste in rete mentre questa non risponde: una si può usare al suo posto. Vuoto quando risponde */
  found: readonly FoundPrinter[];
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
  const id = printerKey(printer);
  // La stampante e il suo indirizzo: una risposta partita con altri non conta
  const key = `${id}|${endpointKey(printer.target)}`;
  const [status, setStatus] = useState<PrinterStatus | null>(null);
  const [lastGood, setLastGood] = useState<PrinterStatus | null>(() => loadLastStatus(id));
  const [error, setError] = useState<CommandError | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [moved, setMoved] = useState<SavedPrinter | null>(null);
  const [found, setFound] = useState<readonly FoundPrinter[]>(NOBODY);
  // Un'altra stampante, o la stessa altrove: si riparte già in questo disegno,
  // senza mostrare nemmeno per un attimo lo stato di prima
  const [shown, setShown] = useState({ id, key });
  if (shown.key !== key) {
    setShown({ id, key });
    setStatus(null);
    setError(null);
    setMoved(null);
    setFound(NOBODY);
    if (shown.id !== id) {
      setLastGood(loadLastStatus(id));
      setRefreshing(false);
    }
  }

  const failures = useRef(0);
  // Il risparmio energetico che si sa: dall'ultima lettura o dallo stato
  // salvato. Solo qui un "ancora da leggere" diventa quello che si sapeva
  const powerSave = useRef<boolean | null>(lastGood?.powerSave ?? null);
  // Una richiesta che finisce dopo lo smontaggio non deve toccare lo stato
  const alive = useRef(true);
  const lastRediscover = useRef(0);
  const printerRef = useRef(printer);
  printerRef.current = printer;
  const keyRef = useRef(key);
  keyRef.current = key;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  // Durante una stampa o una scansione la destinazione non cambia: il lavoro si ferma, non si sposta
  const tryRediscover = useCallback(async () => {
    if (busyRef.current || Date.now() - lastRediscover.current < REDISCOVER_EVERY_MS) return;
    lastRediscover.current = Date.now();
    const asked = keyRef.current;
    try {
      const found = await discoverPrinters(3000);
      if (!alive.current || busyRef.current || keyRef.current !== asked) return;
      setFound(found);
      const wanted = printerRef.current.uuid;
      const same = wanted && found.find((f) => normalizeUuid(f.uuid) === wanted);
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
    // Rinominata nel frattempo: vale il nome di adesso
    onPrinterMoved({ ...printerRef.current, target: moved.target });
  }, [moved, onPrinterMoved]);
  const dismissMove = useCallback(() => setMoved(null), []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Prima del giro qui sotto, che con `key` riparte anche lui
  useEffect(() => {
    failures.current = 0;
    lastRediscover.current = 0;
    powerSave.current = loadLastStatus(id)?.powerSave ?? null;
  }, [id, key]);

  // Con `key` fra le dipendenze un indirizzo nuovo fa ripartire il giro
  const read = useCallback(async (manual: boolean) => {
    if (manual) setRefreshing(true);
    let next = busyRef.current ? POLL_BUSY_MS : POLL_OK_MS;
    // Cambiata stampante mentre rispondeva: è lo stato di un'altra (il giro riparte da sé, usePoll)
    const stale = () => !alive.current || keyRef.current !== key;
    try {
      const fresh = await printerStatus(printerRef.current.target, manual);
      if (stale()) return next;
      if (isStranger(printerRef.current, fresh)) throw STRANGER;
      // Ancora da leggere (null, all'avvio) non vuol dire "no": resta quello
      // che si sapeva, così l'etichetta non sparisce per tornare poco dopo
      const s = fresh.powerSave === null ? { ...fresh, powerSave: powerSave.current } : fresh;
      powerSave.current = s.powerSave;
      failures.current = 0;
      setStatus(s);
      setFound(NOBODY);
      setLastGood(s);
      setError(null);
      saveLastStatus(id, s);
    } catch (e) {
      next = POLL_ERROR_MS;
      if (stale()) return next;
      failures.current += 1;
      setStatus(null);
      const err = asCommandError(e);
      setError(err);
      // La stampa bloccata non va sollecitata: si torna quando l'app riprova
      next = Math.max(POLL_ERROR_MS, err.retryInMs ?? 0);
      // Bloccata vuol dire accesa e allo stesso indirizzo: niente da ritrovare
      if (failures.current >= REDISCOVER_AFTER && err.kind !== "stalled") void tryRediscover();
    } finally {
      if (!stale()) setRefreshing(false);
    }
    // Visibile ma in secondo piano (di fianco a un'altra app): di rado
    if (!document.hasFocus()) next = Math.max(next, POLL_UNFOCUSED_MS);
    return next;
  }, [id, key, tryRediscover]);
  const poll = usePoll(read, POLL_OK_MS, true, RECHECK_ON_FOCUS_MS);

  return {
    status,
    stranger: error === STRANGER,
    lastGood,
    error,
    loading: !status && !error,
    refreshing,
    refresh: () => poll(true),
    // Una proposta arrivata prima della stampa o della scansione non si mostra durante
    moved: busy ? null : moved,
    // Anche se la ricerca finisce dopo che ha risposto, o che si è bloccata
    found: busy || !error || error.kind === "stalled" ? NOBODY : found,
    acceptMove,
    dismissMove,
  };
}
