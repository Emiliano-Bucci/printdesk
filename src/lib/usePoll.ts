// Una lettura che si ripete da sola, con le regole di tutte le letture della
// stampante: una alla volta, ferma in secondo piano, di nuovo al ritorno.
import { useCallback, useEffect, useRef } from "react";

/**
 * Chiama `read` subito, poi `ms` dopo la fine di ogni lettura, solo con
 * `active`. Una lettura alla volta: il server della stampante ha pochi posti.
 * Con la finestra in secondo piano non legge; al ritorno (arrivano sia
 * "visibilitychange" sia "focus": la seconda trova la prima in corso) rilegge,
 * subito o, con `recheckMs`, se l'ultima lettura è più vecchia di così.
 *
 * `read` non deve lanciare errori; può restituire l'attesa prima della
 * prossima lettura, al posto di `ms`. Un `read` nuovo fa ripartire il giro:
 * se una lettura è ancora in corso, la nuova parte appena lei finisce.
 * Restituisce la lettura a comando (`manual` arriva a `read`).
 */
export function usePoll(
  read: (manual: boolean) => Promise<number | void>,
  ms: number,
  active = true,
  recheckMs?: number,
): (manual?: boolean) => void {
  const readRef = useRef(read);
  readRef.current = read;
  const inFlight = useRef(false);
  /** Ripartito mentre una lettura era in corso: la prossima parte subito */
  const again = useRef(false);
  const live = useRef(false);
  /** Il `read` della lettura in corso, e se da allora il giro si è fermato (`active` falso) */
  const readingWith = useRef(read);
  const pausedSince = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const lastAt = useRef(0);

  const poll = useCallback(
    async (manual = false) => {
      if (inFlight.current) return;
      inFlight.current = true;
      readingWith.current = readRef.current;
      pausedSince.current = false;
      lastAt.current = Date.now();
      window.clearTimeout(timer.current);
      let next = ms;
      try {
        next = (await readRef.current(manual)) ?? ms;
      } finally {
        inFlight.current = false;
        if (again.current) {
          again.current = false;
          next = 0;
        }
        if (live.current && document.visibilityState === "visible") {
          timer.current = window.setTimeout(poll, next);
        }
      }
    },
    [ms],
  );

  useEffect(() => {
    if (!active) {
      pausedSince.current = true;
      return;
    }
    live.current = true;
    // Rimontato con lo stesso `read` e senza pause (React in sviluppo monta
    // due volte): la lettura in corso basta, il giro riprende alla sua fine
    if (!inFlight.current) void poll();
    else if (readingWith.current !== read || pausedSince.current) again.current = true;
    const onVisible = () => {
      if (document.visibilityState !== "visible") window.clearTimeout(timer.current);
      else if (recheckMs === undefined || Date.now() - lastAt.current > recheckMs) void poll();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      live.current = false;
      again.current = false;
      window.clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [active, read, poll, recheckMs]);

  return useCallback((manual?: boolean) => void poll(manual), [poll]);
}
