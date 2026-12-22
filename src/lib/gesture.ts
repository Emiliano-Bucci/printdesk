// Un gesto fa una cosa sola, sui pulsanti che dopo il clic ne fanno un'altra
// (Scansiona diventa Ferma) o la rifanno sulla pagina dopo (Elimina pagina).
import type { KeyboardEvent, MouseEvent } from "react";

/** Dal secondo clic di fila in poi non conta; `detail` è 0 da tastiera */
export const onceAGesture = (run: () => void) => (e: MouseEvent) => {
  if (e.detail <= 1) run();
};

/** Nemmeno la ripetizione di Invio tenuto premuto */
export const noRepeat = (e: KeyboardEvent) => {
  if (e.repeat) e.preventDefault();
};
