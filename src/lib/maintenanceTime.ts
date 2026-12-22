// Il tempo di un comando di manutenzione (maintenance.rs dice quanto tiene
// occupata la stampante, al massimo): i minuti che mancano e l'avanzamento,
// per la riga della pagina Stampante, il titolo e la pillola.
import { useEffect, useState } from "react";

/** "un minuto", "3 minuti": quanto manca al più, arrotondato in su */
export function minutesLeft(until: number, now: number): string {
  const minutes = Math.max(1, Math.ceil((until - now) / 60_000));
  return minutes === 1 ? "un minuto" : `${minutes} minuti`;
}

/**
 * L'avanzamento da 0 a 1, a scatti del 5%: la barra non si muove a ogni
 * secondo (il tempo è un massimo, non una stima precisa) e resta ferma negli
 * screenshot
 */
export function maintenanceProgress(since: number, until: number, now: number): number {
  const total = until - since;
  if (total <= 0) return 1;
  return Math.min(1, Math.max(0, Math.floor(((now - since) / total) * 20) / 20));
}

/** L'ora, rinfrescata ogni `everyMs` mentre serve */
export function useNow(ticking: boolean, everyMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(t);
  }, [ticking, everyMs]);
  return now;
}
