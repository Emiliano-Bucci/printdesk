// Spostare un documento nel Cestino, da Documenti, dai Recenti o dal foglio aperto: sparisce subito, e per 6 secondi
// (TRASH_DELAY_MS) si può annullare. Sta nella Shell: l'avviso resta anche cambiando pagina.
import { useCallback, useEffect, useRef, useState } from "react";
import { TRASH_DELAY_MS, type ArchiveState } from "./useArchive";
import { documentPreviews } from "./usePreview";

interface Doc {
  id: string;
  /** Come si chiama nell'avviso */
  name: string;
}

export interface TrashState {
  move: (doc: Doc) => void;
  /** L'avviso con Annulla: null quando non c'è, o i documenti sono già nel Cestino */
  notice: string | null;
  /** Rimette tutti quelli dell'avviso */
  undo: () => void;
  /** Perché questo documento ora non si elimina */
  off: (id: string) => string | undefined;
}

/** `printing`: il foglio che si sta stampando */
export function useTrash({ trash, undoTrash }: ArchiveState, printing: string | null): TrashState {
  const [trashed, setTrashed] = useState<readonly Doc[]>([]);
  const timers = useRef(new Map<string, number>());
  const forget = useCallback((id: string) => {
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setTrashed((all) => all.filter((d) => d.id !== id));
  }, []);
  useEffect(() => {
    const running = timers.current;
    return () => running.forEach((timer) => window.clearTimeout(timer));
  }, []);
  const move = useCallback(
    (doc: Doc) => {
      trash(doc.id);
      documentPreviews.drop(doc.id);
      forget(doc.id);
      setTrashed((all) => [...all, doc]);
      timers.current.set(
        doc.id,
        window.setTimeout(() => forget(doc.id), TRASH_DELAY_MS),
      );
    },
    [trash, forget],
  );
  return {
    move,
    notice: trashed.length === 0 ? null : trashed.length === 1 ? `${trashed[0].name} è nel Cestino` : `${trashed.length} documenti sono nel Cestino`,
    undo: () => {
      for (const { id } of trashed) {
        undoTrash(id);
        forget(id);
      }
    },
    off: (id) => (id === printing ? "Non durante una stampa" : undefined),
  };
}
