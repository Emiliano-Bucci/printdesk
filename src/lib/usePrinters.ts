// Le stampanti conosciute e quella in uso: un solo posto le cambia, e quello
// che si vede è sempre quello che è salvato.
import { useCallback, useMemo, useState } from "react";
import type { PrinterStatus } from "../api";
import { addPrinter, forgetPrinter, loadPrinter, loadPrinters, migratePrinters, printerKey, renamePrinter, saveLastStatus, savePrinter, type SavedPrinter } from "./storage";

export interface Printers {
  /** Nell'ordine in cui sono state aggiunte, quella in uso compresa */
  all: SavedPrinter[];
  /** null al primo avvio, o tolta quella in uso */
  active: SavedPrinter | null;
  /** Aggiunge (o aggiorna) una stampante senza usarla; con `status` se ne sa già lo stato */
  add: (p: SavedPrinter, status?: PrinterStatus) => void;
  /** Quella in uso da adesso, aggiunta se non c'è */
  use: (p: SavedPrinter, status?: PrinterStatus) => void;
  /** Vuoto: torna a chiamarsi con il suo modello */
  rename: (key: string, name: string) => void;
  forget: (key: string) => void;
}

const load = () => ({ all: loadPrinters(), active: loadPrinter() });

export function usePrinters(): Printers {
  const [saved, setSaved] = useState(() => {
    migratePrinters();
    return load();
  });
  const add = useCallback((p: SavedPrinter, status?: PrinterStatus) => {
    const known = addPrinter(p);
    if (status) saveLastStatus(printerKey(known), status);
    setSaved(load());
  }, []);
  const use = useCallback((p: SavedPrinter, status?: PrinterStatus) => {
    const known = savePrinter(p);
    if (status) saveLastStatus(printerKey(known), status);
    setSaved(load());
  }, []);
  const rename = useCallback((key: string, name: string) => {
    renamePrinter(key, name);
    setSaved(load());
  }, []);
  const forget = useCallback((key: string) => {
    forgetPrinter(key);
    setSaved(load());
  }, []);
  return useMemo(() => ({ ...saved, add, use, rename, forget }), [saved, add, use, rename, forget]);
}
