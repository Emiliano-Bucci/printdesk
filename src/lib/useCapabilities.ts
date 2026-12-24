// Capacità della stampante: quelle salvate subito, poi quelle lette dal vivo.
import { useCallback, useEffect, useRef, useState } from "react";
import { asCommandError, endpointKey, printerCapabilities, type Capabilities, type CommandError } from "../api";
import { STRANGER } from "./usePrinterStatus";
import { loadCapabilities, printerKey, saveCapabilities, type SavedPrinter } from "./storage";

export interface CapabilitiesState {
  caps: Capabilities | null;
  error: CommandError | null;
  loading: boolean;
  /** Legge dal vivo, se non è già stato fatto con questa stampante */
  ensure: () => void;
  retry: () => void;
}

/**
 * Chi risponde all'indirizzo, dallo stato: lei, un'altra stampante, o non si sa
 * ancora. La risposta sulle capacità non lo dice: si ricordano solo quando è lei
 */
export type Answering = "here" | "stranger" | "unknown";

export function useCapabilities(printer: SavedPrinter, answering: Answering = "here"): CapabilitiesState {
  const key = printerKey(printer);
  // Anche l'indirizzo: ritrovata altrove, si rileggono
  const place = `${key}|${endpointKey(printer.target)}`;
  const stranger = answering === "stranger";
  const [caps, setCaps] = useState<Capabilities | null>(() => loadCapabilities(key));
  const [error, setError] = useState<CommandError | null>(null);
  const [loading, setLoading] = useState(false);
  /** L'ultima richiesta: una rifatta scarta quella prima, anche allo stesso indirizzo */
  const asked = useRef<{ place: string } | null>(null);
  /** Lette dal vivo ma non ancora ricordate: non si sa ancora chi ha risposto */
  const unsaved = useRef<Capabilities | null>(null);
  // Un'altra stampante (o un'estranea all'indirizzo di questa): subito quelle ricordate, mai per un attimo quelle di prima
  const shownKey = `${place}|${stranger}`;
  const [shownFor, setShownFor] = useState(shownKey);
  if (shownFor !== shownKey) {
    setShownFor(shownKey);
    setCaps(loadCapabilities(key));
    setError(null);
    setLoading(false);
  }
  const now = useRef({ place, answering });
  now.current = { place, answering };
  const targetRef = useRef(printer.target);
  targetRef.current = printer.target;
  // Tolta l'ultima stampante, una risposta tardiva non riscrive quello che si è appena dimenticato
  useEffect(
    () => () => {
      asked.current = null;
    },
    [],
  );

  useEffect(() => {
    if (stranger) {
      asked.current = null;
      unsaved.current = null;
    }
  }, [stranger]);
  useEffect(() => {
    unsaved.current = null;
  }, [place]);
  useEffect(() => {
    if (answering !== "here" || !unsaved.current) return;
    saveCapabilities(key, unsaved.current);
    unsaved.current = null;
  }, [answering, key]);

  const load = useCallback(async () => {
    if (stranger) return;
    const mine = { place };
    asked.current = mine;
    setLoading(true);
    // Cambiata stampante o indirizzo, o scoperta un'estranea, mentre rispondeva: non sono le sue
    const current = () => now.current.place === place && asked.current === mine;
    try {
      const c = await printerCapabilities(targetRef.current);
      if (!current()) return;
      setCaps(c);
      setError(null);
      setLoading(false);
      if (now.current.answering === "here") saveCapabilities(key, c);
      else unsaved.current = c;
    } catch (e) {
      if (!current()) return;
      asked.current = null; // alla prossima occasione riprova
      setError(asCommandError(e));
      setLoading(false);
    }
  }, [key, place, stranger]);

  const ensure = useCallback(() => {
    if (asked.current?.place !== place) void load();
  }, [place, load]);

  return { caps, error: stranger && !caps ? STRANGER : error, loading, ensure, retry: () => void load() };
}
