// Le carte che la stampante stampa senza bordi: una richiesta a parte, fatta
// solo quando la carta scelta lo rende utile (borderlessMatters), perché la
// stampante può metterci a prepararla e intanto la coda è ferma.
import { useCallback, useRef, useState } from "react";
import { endpointKey, printerBorderless, type BorderlessMedia, type Endpoint } from "../api";

export interface BorderlessState {
  /** Vuoto finché non arrivano, e anche se la richiesta fallisce */
  media: BorderlessMedia[];
  loading: boolean;
  /** Sono arrivate per questo indirizzo (vuote anche se la richiesta è fallita); assente vale false */
  read?: boolean;
  /** L'ultima richiesta è fallita: non si sa quali carte può; assente vale false */
  failed?: boolean;
  /** Le chiede, se a questo indirizzo non sono già arrivate o in arrivo */
  ensure: () => void;
}

const NONE: BorderlessMedia[] = [];

interface Read {
  /** L'indirizzo a cui sono state chieste (endpointKey) */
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
 * e un fallimento per qualche minuto.
 */
export function useBorderless(target: Endpoint): BorderlessState {
  const key = endpointKey(target);
  const [read, setRead] = useState<Read | null>(null);
  const asked = useRef<string | null>(null);
  const targetRef = useRef(target);
  targetRef.current = target;

  const ensure = useCallback(() => {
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
  }, [key]);

  const current = read?.key === key ? read : null;
  return {
    media: current?.media ?? NONE,
    loading: current?.loading ?? false,
    read: !!current && !current.loading,
    failed: current?.failed ?? false,
    ensure,
  };
}
