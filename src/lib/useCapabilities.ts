// Capacità della stampante: quelle salvate subito, poi quelle lette dal vivo.
import { useCallback, useEffect, useRef, useState } from "react";
import { asCommandError, printerCapabilities, type Capabilities, type CommandError } from "../api";
import { loadCapabilities, saveCapabilities, type SavedPrinter } from "./storage";

export interface CapabilitiesState {
  caps: Capabilities | null;
  error: CommandError | null;
  loading: boolean;
  /** Legge dal vivo, se non è già stato fatto con questa stampante */
  ensure: () => void;
  retry: () => void;
}

export const printerKey = (p: SavedPrinter) => p.uuid ?? p.target.host;

export function useCapabilities(printer: SavedPrinter): CapabilitiesState {
  const key = printerKey(printer);
  const [caps, setCaps] = useState<Capabilities | null>(() => loadCapabilities(key));
  const [error, setError] = useState<CommandError | null>(null);
  const [loading, setLoading] = useState(false);
  const fetchedFor = useRef<string | null>(null);
  const targetRef = useRef(printer.target);
  targetRef.current = printer.target;

  // Stampante cambiata: si riparte da quelle salvate per lei. Al montaggio
  // useState le ha già lette.
  const shownFor = useRef(key);
  useEffect(() => {
    if (shownFor.current === key) return;
    shownFor.current = key;
    setCaps(loadCapabilities(key));
    setError(null);
    fetchedFor.current = null;
  }, [key]);

  const load = useCallback(async () => {
    fetchedFor.current = key;
    setLoading(true);
    try {
      const c = await printerCapabilities(targetRef.current);
      if (fetchedFor.current !== key) return;
      setCaps(c);
      setError(null);
      saveCapabilities(key, c);
    } catch (e) {
      if (fetchedFor.current !== key) return;
      fetchedFor.current = null; // alla prossima occasione riprova
      setError(asCommandError(e));
    } finally {
      setLoading(false);
    }
  }, [key]);

  const ensure = useCallback(() => {
    if (fetchedFor.current !== key) void load();
  }, [key, load]);

  return { caps, error, loading, ensure, retry: () => void load() };
}
