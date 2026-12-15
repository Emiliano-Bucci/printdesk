// Stato dell'alimentatore, tenuto aggiornato mentre serve: fogli messi o
// tolti si vedono senza dover cambiare impostazione.
import { useEffect, useState } from "react";
import { scannerStatus, type AdfKind, type Endpoint } from "../api";

/** Ogni quanto rileggerlo mentre la schermata è aperta */
const FEEDER_POLL_MS = 7_000;

/** Lo stato dell'alimentatore di `target`, letto solo con `active` (alimentatore
 *  scelto, nessuna scansione in corso) e finestra visibile: subito, al ritorno
 *  sulla finestra e ogni 7 secondi. null quando non si sa. */
export function useFeederStatus(target: Endpoint | null, active: boolean): AdfKind | null {
  const [adf, setAdf] = useState<AdfKind | null>(null);

  useEffect(() => {
    if (!active || !target) return;
    let alive = true;
    let inFlight = false;
    const read = async () => {
      if (inFlight || document.visibilityState !== "visible") return;
      inFlight = true;
      try {
        const { adf: next } = await scannerStatus(target);
        if (alive) setAdf(next);
      } catch {
        if (alive) setAdf(null);
      } finally {
        inFlight = false;
      }
    };
    void read();
    const timer = window.setInterval(read, FEEDER_POLL_MS);
    // Tornando sulla finestra arrivano sia "focus" sia "visibilitychange":
    // la seconda trova la prima ancora in corso e non parte
    window.addEventListener("focus", read);
    document.addEventListener("visibilitychange", read);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", read);
      document.removeEventListener("visibilitychange", read);
      // Alla prossima attivazione non si mostra uno stato vecchio
      setAdf(null);
    };
  }, [target, active]);

  return adf;
}
