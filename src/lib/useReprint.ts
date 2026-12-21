// Ristampa così e Modifica (Cambia e stampa) di una stampa archiviata:
// rileggono file e impostazioni (document_file e print_settings) e passano
// all'editor. Li usano Documenti (il pannello della stampa scelta) e la
// Scrivania (le stampe nei Recenti).
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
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
 *
 * Un nuovo clic toglie solo l'errore che l'hook ha messo lui: la riga di
 * `onError` può essere di tutti (sulla Scrivania è quella dell'Archivio, con
 * gli errori di Modifica delle scansioni e della lettura dell'archivio), e un
 * messaggio d'altri resta finché non lo cambia chi l'ha scritto.
 */
export function useReprint(onReprint: OnReprint, onError: Dispatch<SetStateAction<string | null>>) {
  const [busy, setBusy] = useState<ReprintBusy | null>(null);
  const lock = useRef(false);
  // L'ultimo errore messo da qui e non ancora tolto
  const shown = useRef<string | null>(null);
  // onError in un ref: lo smontaggio non deve dipendere dalla sua identità
  // (un onError nuovo a ogni giro toglierebbe l'errore appena messo)
  const sink = useRef(onError);
  useEffect(() => {
    sink.current = onError;
  }, [onError]);
  // Toglie l'errore messo da qui, se la riga mostra ancora quello
  const clearMine = useCallback(() => {
    const mine = shown.current;
    if (mine === null) return;
    shown.current = null;
    sink.current((current) => (current === mine ? null : current));
  }, []);
  // Lasciata la pagina mentre si rilegge: non si apre più niente. E il suo
  // errore se ne va con lei: chi la rimonta non saprebbe più che è suo
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearMine();
    };
  }, [clearMine]);
  const reprint = useCallback(
    async (id: string, auto: boolean, openedBy?: string) => {
      if (lock.current) return;
      lock.current = true;
      setBusy({ id, auto });
      clearMine();
      const print = await reopenPrint(id);
      if (!alive.current) return;
      if (typeof print === "string") {
        shown.current = print;
        onError(print);
      } else if (onReprint(print, auto, openedBy)) return;
      lock.current = false;
      setBusy(null);
    },
    [onReprint, onError, clearMine],
  );
  return { busy, reprint };
}
