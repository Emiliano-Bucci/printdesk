// Le carte che la stampante stampa senza bordi: una richiesta a parte, fatta
// solo quando la carta scelta lo rende utile (borderlessMatters), perché la
// stampante può metterci a prepararla e intanto la coda è ferma.
import { useCallback, useEffect, useRef, useState } from "react";
import { endpointKey, printerBorderless, type BorderlessMedia } from "../api";
import { printerKey, type SavedPrinter } from "./storage";

export interface BorderlessState {
  /** Vuoto finché non arrivano, e anche se la richiesta fallisce */
  media: BorderlessMedia[];
  loading: boolean;
  /** Di quale stampante (printerKey): una scelta in attesa della risposta cade se si cambia */
  printer?: string;
  /** Sono arrivate per questo indirizzo (vuote anche se la richiesta è fallita); assente vale false */
  read?: boolean;
  /** L'ultima richiesta è fallita: non si sa quali carte può; assente vale false */
  failed?: boolean;
  /** Le chiede, se a questo indirizzo non sono già arrivate o in arrivo */
  ensure: () => void;
}

const NONE: BorderlessMedia[] = [];

interface Read {
  /** La stampante e l'indirizzo a cui sono state chieste */
  key: string;
  media: BorderlessMedia[];
  loading: boolean;
  failed: boolean;
}

/**
 * Sta nelle sezioni, accanto alle capacità: il modulo di stampa si smonta e
 * si rimonta spesso (un altro file, la fine di una stampa), e ogni volta non
 * deve tornare a chiedere. Si chiede di nuovo solo a un indirizzo nuovo (la
 * stampante ritrovata altrove); Rust tiene comunque la risposta per indirizzo,
 * e un fallimento per qualche minuto. `stranger`: all'indirizzo risponde
 * un'altra stampante. Non si chiede a lei, e tornata la sua si rilegge.
 */
export function useBorderless(printer: SavedPrinter, stranger = false): BorderlessState {
  const { target } = printer;
  const id = printerKey(printer);
  // Anche la stampante: allo stesso indirizzo, da un'altra parte, ce n'è un'altra
  const key = `${id}|${endpointKey(target)}`;
  const [read, setRead] = useState<Read | null>(null);
  if (stranger && read) setRead(null);
  const asked = useRef<string | null>(null);
  const targetRef = useRef(target);
  targetRef.current = target;

  useEffect(() => {
    if (stranger) asked.current = null;
  }, [stranger]);
  const ensure = useCallback(() => {
    if (stranger) return;
    if (asked.current === key) return;
    asked.current = key;
    setRead({ key, media: NONE, loading: true, failed: false });
    // Solo la risposta dell'indirizzo di adesso: una vecchia arrivata tardi si ignora
    const done = (media: BorderlessMedia[], failed = false) =>
      setRead((r) => (r?.key === key ? { key, media, loading: false, failed } : r));
    printerBorderless(targetRef.current).then((media) => done(media), () => {
      // Si potrà chiedere di nuovo (un altro file, un'altra carta): Rust tiene
      // il fallimento per qualche minuto, quindi intanto non parte niente
      if (asked.current === key) asked.current = null;
      done(NONE, true);
    });
  }, [key, stranger]);

  const current = read?.key === key ? read : null;
  return {
    printer: id,
    media: current?.media ?? NONE,
    loading: current?.loading ?? false,
    // Un'estranea vale come una domanda senza risposta: chi aspetta smette, e lo dice
    read: stranger || (!!current && !current.loading),
    failed: stranger || (current?.failed ?? false),
    ensure,
  };
}
