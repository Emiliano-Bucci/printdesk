// Un menu dietro un pulsante (Aggiungi, i tre puntini): si apre anche con la freccia giù, le frecce passano da una
// voce all'altra, e chiudendolo il fuoco torna al pulsante.
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";

/** `keep`: un tasto che il menu lascia passare, chiudendosi (⌘O di Aggiungi) */
export function useMenu(button: RefObject<HTMLButtonElement | null>, keep?: (e: KeyboardEvent) => boolean) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const entries = () => Array.from(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? []);

  useEffect(() => {
    if (!open) return;
    entries()[0]?.focus({ preventScroll: true });
    const onDown = (e: MouseEvent) => {
      const inside = e.target instanceof Node && (menu.current?.contains(e.target) || button.current?.contains(e.target));
      if (!inside) setOpen(false);
    };
    // In cattura: chi ferma il clic (il foglio) non lascia il menu aperto
    document.addEventListener("mousedown", onDown, true);
    return () => document.removeEventListener("mousedown", onDown, true);
  }, [open, button]);

  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  const onMenuKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      return close();
    }
    if (e.key === "Tab" || keep?.(e)) return close();
    const all = entries();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    all[(to + all.length) % all.length]?.focus({ preventScroll: true });
  };
  /** La freccia giù sul pulsante apre il menu, come un clic */
  const onButtonKey = (show: () => void) => (e: KeyboardEvent) => {
    if (e.key !== "ArrowDown" || open) return;
    e.preventDefault();
    e.stopPropagation();
    show();
  };
  return { open, setOpen, menu, close, onMenuKey, onButtonKey };
}
