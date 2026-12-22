// Annulla e ripeti: gli stati di prima, quello di adesso e quelli annullati. Solo funzioni pure, su valori
// immutabili che si dividono le parti non cambiate: cento passi non sono cento copie.

export interface History<T> {
  past: readonly T[];
  present: T;
  future: readonly T[];
  /** Il gesto in corso: i suoi cambi sono un passo solo */
  gesture: string | null;
}

/** Quanti passi si possono annullare */
export const MAX_STEPS = 100;

export const startHistory = <T>(present: T): History<T> => ({ past: [], present, future: [], gesture: null });

export const canUndo = (h: History<unknown>) => h.past.length > 0;
export const canRedo = (h: History<unknown>) => h.future.length > 0;

/**
 * Un cambio. Con `gesture` (un trascinamento, le frecce tenute premute) i cambi
 * di fila con lo stesso nome sono un passo solo, fino a closeGesture; un gesto
 * che torna al punto di partenza non ne lascia nessuno. "Torna" vuol dire lo
 * stesso oggetto: ogni passo di un trascinamento si calcola dalla composizione
 * di inizio gesto, non da quella del passo prima.
 */
export function change<T>(h: History<T>, next: T, gesture: string | null = null): History<T> {
  if (next === h.present) return h;
  if (gesture !== null && gesture === h.gesture) {
    const before = h.past[h.past.length - 1];
    if (next === before) return { past: h.past.slice(0, -1), present: next, future: [], gesture: null };
    return { ...h, present: next };
  }
  return { past: [...h.past, h.present].slice(-MAX_STEPS), present: next, future: [], gesture };
}

/** Un cambio che non è dell'utente e vale da sempre: tocca anche gli stati di prima e quelli annullati, così Annulla non lo disfa */
export const adjustAll = <T>(h: History<T>, to: (state: T) => T): History<T> => ({
  ...h,
  past: h.past.map(to),
  present: to(h.present),
  future: h.future.map(to),
});

/** Il gesto è finito: il prossimo cambio è un passo nuovo, anche con lo stesso nome */
export const closeGesture = <T>(h: History<T>): History<T> => (h.gesture === null ? h : { ...h, gesture: null });

export function undo<T>(h: History<T>): History<T> {
  if (!canUndo(h)) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future], gesture: null };
}

export function redo<T>(h: History<T>): History<T> {
  if (!canRedo(h)) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), gesture: null };
}
