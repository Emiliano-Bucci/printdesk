// Il fuoco e i tasti di una finestra sopra la pagina (components/Reveal.tsx, Dialog).
import { useEffect, useRef, type RefObject } from "react";
import { useDialogLeaving } from "../components/Reveal";

/** Quello che prende il focus con Tab dentro la finestra */
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Il focus entra nella finestra `box`; Esc la chiude, Tab gira dentro di lei.
 * `sealed`: si apre sopra un foglio o un ritaglio, e i loro tasti (Esc, Canc, le frecce, ⌘O) non ci arrivano
 */
export function useDialogKeys(box: RefObject<HTMLElement | null>, onClose: () => void, sealed = false) {
  const leaving = useDialogLeaving();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    // Mentre esce i tasti sono già della pagina
    if (leaving) return;
    box.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (sealed) {
        e.stopImmediatePropagation();
        const writing = e.target instanceof Element && e.target.closest("input, textarea");
        // Dove non si scrive, WebKit con Backspace tornerebbe alla pagina di prima
        if ((e.metaKey && e.key.toLowerCase() === "o") || (e.key === "Backspace" && !writing)) e.preventDefault();
      }
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      const el = box.current;
      if (e.key !== "Tab" || !el) return;
      // Sempre a mano: WebKit su Mac salta i pulsanti con Tab, e il focus uscirebbe
      e.preventDefault();
      const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (!items.length) return el.focus({ preventScroll: true });
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (at <= 0 ? items.length - 1 : at - 1) : at < 0 || at === items.length - 1 ? 0 : at + 1;
      items[next]?.focus();
    };
    window.addEventListener("keydown", onKey, sealed);
    return () => window.removeEventListener("keydown", onKey, sealed);
  }, [box, leaving, sealed]);
}
