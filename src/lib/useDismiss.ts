// Un riquadro sotto il suo pulsante (la pillola, «Cambia»): Esc o un clic fuori lo chiudono.
import { useCallback, useEffect, useRef, type RefObject } from "react";

/** Quello che prende il fuoco col clic */
const FOCUSABLE = "button, a[href], input, select, textarea, [tabindex], [contenteditable]";

/** `wrap`: pulsante e riquadro insieme. Restituisce come chiuderlo: `refocus`, il fuoco torna al pulsante */
export function useDismiss(open: boolean, wrap: RefObject<HTMLElement | null>, button: RefObject<HTMLElement | null>, onClose: () => void) {
  const latest = useRef(onClose);
  latest.current = onClose;
  const close = useCallback(
    (refocus: boolean) => {
      latest.current();
      if (refocus) button.current?.focus({ preventScroll: true });
    },
    [button],
  );
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      close(true);
    };
    // Un clic fuori chiude e il fuoco torna al pulsante; su un altro controllo va a lui
    const onDown = (e: MouseEvent) => {
      if (wrap.current && e.target instanceof Node && wrap.current.contains(e.target)) return;
      const onControl = e.target instanceof Element && e.target.closest(FOCUSABLE);
      // Su un punto qualunque il clic porterebbe il fuoco sul body
      if (!onControl) e.preventDefault();
      close(!onControl);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open, close, wrap]);
  return close;
}
