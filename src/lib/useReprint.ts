// Ristampa così e Modifica (Cambia e stampa) di una stampa archiviata:
// rileggono file e impostazioni (document_file e print_settings) e passano
// all'editor. Li usano Documenti (il pannello della stampa scelta) e la
// Scrivania (le stampe nei Recenti).
import { useCallback, useEffect, useRef, useState } from "react";
import { reopenPrint, type ReopenedPrint } from "./useArchive";

/**
 * Apre nell'editor una stampa riaperta; `auto`: parte da sola (Ristampa così).
 * `openedBy`: il data-opener del pulsante, dove torna il focus chiudendo
 * l'editor. false se ora non si può (è partita una stampa nel frattempo).
 */
export type OnReprint = (print: ReopenedPrint, auto: boolean, openedBy?: string) => boolean;

/** La stampa che si sta rileggendo, e con quale comando */
export interface ReprintBusy {
  id: string;
  auto: boolean;
}

/**
 * Un clic alla volta per tutto chi usa l'hook: il blocco è un ref, perché due
 * clic nello stesso giro vedrebbero ancora `busy` vuoto. Se la stampa non si
 * rilegge, il motivo va a `onError` e i pulsanti tornano accesi; aperta, si
 * passa all'editor e chi l'ha chiesta se ne va (resta occupato).
 */
export function useReprint(onReprint: OnReprint, onError: (message: string | null) => void) {
  const [busy, setBusy] = useState<ReprintBusy | null>(null);
  const lock = useRef(false);
  // Lasciata la pagina mentre si rilegge: non si apre più niente
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const reprint = useCallback(
    async (id: string, auto: boolean, openedBy?: string) => {
      if (lock.current) return;
      lock.current = true;
      setBusy({ id, auto });
      onError(null);
      const print = await reopenPrint(id);
      if (!alive.current) return;
      if (typeof print === "string") onError(print);
      else if (onReprint(print, auto, openedBy)) return;
      lock.current = false;
      setBusy(null);
    },
    [onReprint, onError],
  );
  return { busy, reprint };
}
