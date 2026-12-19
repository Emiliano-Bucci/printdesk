// I file che arrivano dal Mac ("Apri con" nel Finder, «Stampa con PrintDesk»
// nel menu PDF): la parte Rust li mette in coda e manda `document-opened`.
// Si prende la coda all'avvio (i file arrivati prima della finestra) e a ogni
// evento, una lettura alla volta.
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef } from "react";
import { DOCUMENT_OPENED, takeOpenedDocuments } from "../api";

/**
 * Chiama `onFiles` con i file arrivati, nell'ordine di arrivo, quando ce ne
 * sono. Una lettura che fallisce non dice niente: la pagina resta com'è.
 */
export function useIncoming(onFiles: (files: File[]) => void) {
  const callback = useRef(onFiles);
  callback.current = onFiles;
  // Una lettura alla volta: un evento che arriva mentre si legge ne chiede
  // un'altra, subito dopo. Nei ref, non nell'effetto: con StrictMode l'effetto
  // riparte, e una lettura già partita non deve perdere i suoi file
  const reading = useRef(false);
  const again = useRef(false);

  useEffect(() => {
    const take = async () => {
      if (reading.current) {
        again.current = true;
        return;
      }
      reading.current = true;
      try {
        do {
          again.current = false;
          const files = await takeOpenedDocuments().catch(() => [] as File[]);
          if (files.length) callback.current(files);
        } while (again.current);
      } finally {
        reading.current = false;
      }
    };
    const unlisten = listen(DOCUMENT_OPENED, () => void take()).catch(() => null);
    void take();
    return () => {
      void unlisten.then((stop) => stop?.());
    };
  }, []);
}
