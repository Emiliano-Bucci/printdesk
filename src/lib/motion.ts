// Il movimento dell'app: l'unica casa di molle, tempi e distanze (react-spring).
// Qui la molla che fa entrare e uscire un elemento; i pezzi che la usano
// (riquadro, riga che si apre, finestra con il velo) in components/Reveal.tsx.
import { Globals, useSpring, type SpringValue } from "@react-spring/web";
import { useLayoutEffect, useRef, useState } from "react";

/**
 * Smorzamento critico (attrito = 2√tensione): arriva senza rimbalzare. A occhio
 * finisce in circa 0,2 s, l'uscita un po' prima. `precision` taglia la coda, che non si vede
 */
const SPRING = {
  enter: { tension: 700, friction: 53, clamp: true, precision: 0.01 },
  leave: { tension: 1000, friction: 63, clamp: true, precision: 0.01 },
} as const;

/** Di quanti pixel si sposta un riquadro o una finestra mentre compare */
export const TRAVEL = 8;

/** Niente movimento: lo chiede il Mac, o le prove e2e (skipMotion) */
const still = () => !!Globals.skipAnimation || matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Per le prove e2e (src/e2e/mockBackend.ts): tutto appare e sparisce subito */
export const skipMotion = () => Globals.assign({ skipAnimation: true });

export interface Reveal {
  /** Se l'elemento sta nel DOM: anche durante l'uscita */
  shown: boolean;
  /** Sta uscendo: si vede ancora, ma per l'utente non c'è più */
  leaving: boolean;
  /** Cresce a ogni apertura: come `key` fa ripartire da capo il contenuto */
  opening: number;
  /** Da 0 (nascosto) a 1 (al suo posto) */
  t: SpringValue<number>;
}

/**
 * Fa entrare e uscire un elemento che c'è finché `open`. Chi nasce già aperto
 * non si anima: era lì prima (si torna su una pagina, si riapre l'app).
 * `onOpened` parte quando l'elemento, aperto, è al suo posto.
 */
export function useReveal(open: boolean, onOpened?: () => void): Reveal {
  const [was, setWas] = useState(open);
  const [leaving, setLeaving] = useState(false);
  const [opening, setOpening] = useState(0);
  const [{ t }, spring] = useSpring(() => ({ t: open ? 1 : 0 }));
  const opened = useRef(onOpened);
  opened.current = onOpened;

  // Durante il disegno e non in un effetto: l'elemento nasce, o senza
  // movimento sparisce, nello stesso passaggio in cui cambia `open`
  if (open !== was) {
    setWas(open);
    setLeaving(!open && !still());
    if (open) setOpening((n) => n + 1);
    // Senza movimento nasce già al suo posto: messo nell'effetto si vedrebbe un fotogramma dopo
    if (open && still()) spring.set({ t: 1 });
  }

  // Vale solo l'ultimo movimento: riaperto durante l'uscita, quella non toglie più niente
  const last = useRef(0);
  useLayoutEffect(() => {
    const mine = ++last.current;
    const arrived = () =>
      // Un fotogramma dopo: gli stili dell'ultimo passo sono già nella pagina
      requestAnimationFrame(() => {
        if (mine === last.current) opened.current?.();
      });
    if (open ? still() : !leaving) {
      // Niente da animare. Chi nasce chiuso si ferma qui: un setLeaving(false)
      // inutile resterebbe in coda in React, e toglierebbe l'elemento alla prima apertura
      spring.set({ t: open ? 1 : 0 });
      if (open) arrived();
      return;
    }
    void Promise.all(spring.start({ t: open ? 1 : 0, config: open ? SPRING.enter : SPRING.leave })).then(() => {
      if (mine !== last.current) return;
      if (open) arrived();
      else setLeaving(false);
    });
    // `leaving` cambia solo con `open`, o alla fine dell'uscita: lì non c'è niente da far ripartire
  }, [open, spring]);

  return { shown: open || leaving, leaving, opening, t };
}
