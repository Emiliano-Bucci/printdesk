// Stato dell'alimentatore, tenuto aggiornato mentre serve: fogli messi o
// tolti si vedono senza dover cambiare impostazione.
import { useCallback, useEffect, useRef, useState } from "react";
import { scannerStatus, type AdfKind, type Endpoint } from "../api";
import { usePoll } from "./usePoll";

/** Ogni quanto rileggerlo mentre la schermata è aperta */
const FEEDER_POLL_MS = 7_000;

/** Lo stato dell'alimentatore di `target`, letto solo con `active` (alimentatore
 *  scelto, nessuna scansione in corso) e finestra visibile: subito, al ritorno
 *  sulla finestra e ogni 7 secondi. null quando non si sa. */
export function useFeederStatus(target: Endpoint | null, active: boolean): AdfKind | null {
  const [adf, setAdf] = useState<AdfKind | null>(null);
  const on = active && !!target;
  // Una risposta arrivata dopo un cambio (altro scanner, lettura sospesa) si scarta
  const current = useRef<Endpoint | null>(null);
  current.current = on ? target : null;

  const read = useCallback(async () => {
    if (!target) return;
    try {
      const { adf: next } = await scannerStatus(target);
      if (current.current === target) setAdf(next);
    } catch {
      if (current.current === target) setAdf(null);
    }
  }, [target]);
  usePoll(read, FEEDER_POLL_MS, on);

  // Alla prossima attivazione non si mostra uno stato vecchio
  useEffect(() => {
    if (!on) return;
    return () => setAdf(null);
  }, [on, target]);

  return adf;
}
