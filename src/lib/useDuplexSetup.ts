// Come rimettere i fogli per il fronte/retro di questa stampante: la stima di
// partenza finché il foglio di prova non la conferma, poi la scelta salvata.
import { useCallback, useState } from "react";
import type { Duplex } from "./printRun";
import { loadDuplex, saveDuplex, type DuplexSetup, type SavedPrinter } from "./storage";

/**
 * Si legge una volta per stampante: cambiando stampante le sezioni si
 * rimontano (App.tsx). `confirm` salva la scelta del foglio di prova.
 */
export function useDuplexSetup(printer: SavedPrinter): [DuplexSetup, (d: Duplex) => void] {
  const [setup, setSetup] = useState(() => loadDuplex(printer));
  const confirm = useCallback(
    (d: Duplex) => {
      const next = { ...d, checked: true };
      saveDuplex(printer, next);
      setSetup(next);
    },
    [printer],
  );
  return [setup, confirm];
}
