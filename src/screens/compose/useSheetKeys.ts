// Il foglio da tastiera: Annulla e Ripeti, e l'elemento scelto che si sposta, si duplica, si elimina.
import { useEffect, useRef } from "react";
import { moveElement, replaceElement, type Placed } from "../../lib/composition";
import type { CompositionState } from "../../lib/useComposition";
import type { SheetGestures } from "./useSheetGestures";

export const ARROWS: Record<string, readonly [x: number, y: number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const NUDGE = "frecce";

/** Dove si scrive o si sceglie i tasti sono del campo; in una finestra aperta sopra, della finestra */
const ownsKeys = (target: EventTarget | null) =>
  target instanceof Element && !!target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="alertdialog"], [role="menu"]');

/** Mentre si ritaglia il resto del foglio aspetta. Le frecce sono delle maniglie (CropLayer) */
function cropKey(e: KeyboardEvent, { endCrop }: CompositionState): boolean {
  if (e.key === "Escape") {
    endCrop(false);
    return true;
  }
  if (e.key === "Enter") {
    // Un pulsante del pannello fa la sua cosa
    if (e.target instanceof Element && e.target.closest("button") && !e.target.closest("[data-crop]")) return false;
    if (!e.repeat) endCrop(true);
    return true;
  }
  return e.key === "Delete" || (e.metaKey && ["z", "d"].includes(e.key.toLowerCase()));
}

interface Props {
  work: CompositionState;
  gestures: SheetGestures;
  undo: (() => void) | null;
  redo: (() => void) | null;
  onRemove: (e: Placed) => void;
  /** Il foglio aspetta: nessun tasto fa niente */
  frozen: boolean;
}

export function useSheetKeys(props: Props) {
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    /** Vero se il tasto ha fatto qualcosa */
    const run = (e: KeyboardEvent): boolean => {
      const { work, gestures, undo, redo, onRemove, frozen } = latest.current;
      if (frozen) return false;
      const { chosen } = work;
      // Mentre si trascina vale solo Esc, che lascia tutto com'era
      if (gestures.held()) {
        if (e.key === "Escape") gestures.cancel();
        return true;
      }
      if (e.ctrlKey || e.altKey) return false;
      if (work.cropping) return cropKey(e, work);
      if (e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === "z") {
          (e.shiftKey ? redo : undo)?.();
          return true;
        }
        if (key !== "d" || e.shiftKey || !chosen) return false;
        if (!e.repeat) work.duplicate(chosen.id);
        return true;
      }
      if (!chosen) return false;
      const arrow = ARROWS[e.key];
      if (arrow) {
        const mm = e.shiftKey ? 10 : 1;
        // Tenuta premuta è un passo solo: si chiude lasciandola (keyup)
        work.edit((c) => replaceElement(c, chosen.id, (el) => moveElement(el, arrow[0] * mm, arrow[1] * mm)), NUDGE);
        return true;
      }
      if (e.key === "Backspace" || e.key === "Delete") {
        onRemove(chosen);
        return true;
      }
      if (e.key === "Escape") {
        work.choose(null);
        return true;
      }
      return false;
    };
    const down = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && !ownsKeys(e.target) && run(e)) e.preventDefault();
      // Dove non si scrive, WebKit con Backspace tornerebbe alla pagina di prima: il foglio se ne andrebbe
      if (e.key === "Backspace" && !(e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"]'))) e.preventDefault();
    };
    const release = () => {
      const { work, gestures } = latest.current;
      if (work.busy && !gestures.held()) work.endGesture();
    };
    const up = (e: KeyboardEvent) => {
      // Con Cmd premuto il Mac non dice quando si lascia la freccia
      if (ARROWS[e.key] || e.key === "Meta") release();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", release);
    };
  }, []);
}
