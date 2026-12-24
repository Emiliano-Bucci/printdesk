// I tre puntini dell'elemento scelto (tavola componi/elemento-menu.html), accanto al suo angolo in alto a destra
import { BringToFront, Copy, Crop, ImageMinus, RotateCcw, RotateCw, SendToBack } from "lucide-react";
import { css } from "../../../styled-system/css";
import { ActionMenu, type MenuAction } from "../../components/ActionMenu";
import { bounds, replaceElement, stepBackward, stepForward, turnQuarter, type Placed } from "../../lib/composition";
import type { Size } from "../../lib/crop";
import type { CompositionState } from "../../lib/useComposition";
import { dotsRaw } from "./dots";

const SIZE = 30;
/** Fuori dalle maniglie, e quanto può stare fuori dal foglio */
const AWAY = 14;
const OUT = 2;

/**
 * Dove stanno i tre puntini, in pixel dal foglio: a destra dell'elemento; se lì finisce il foglio a sinistra, o sotto.
 * Mai più di un pulsante fuori dal foglio: oltre non si vedrebbero
 */
export function dotsPlace(e: Placed, sheet: Size, scale: number): { left: number; top: number } {
  const b = bounds(e);
  const [left, right, top, bottom] = [b.x, b.x + b.width, b.y, b.y + b.height].map((mm) => mm * scale);
  const [width, height] = [sheet.width * scale, sheet.height * scale];
  const [min, max] = [-SIZE - OUT, width + OUT];
  const at = (x: number, y: number) => ({ left: Math.min(Math.max(min, x), max), top: Math.min(Math.max(0, y), height - SIZE) });
  if (right + AWAY <= max) return at(right + AWAY, top - 7);
  if (left - AWAY - SIZE >= min) return at(left - AWAY - SIZE, top - 7);
  // Largo come il foglio: appena fuori, più in basso della maniglia dell'angolo
  return at(max, bottom - top >= 2 * SIZE ? top + AWAY : bottom + AWAY);
}

export function ElementMenu({
  work,
  element,
  name,
  sheet,
  scale,
  onRemove,
}: {
  work: CompositionState;
  element: Placed;
  name: string;
  sheet: Size;
  scale: number;
  onRemove: (e: Placed) => void;
}) {
  const { id } = element;
  const { elements } = work.sheet;
  const at = elements.findIndex((e) => e.id === id);
  const actions: MenuAction[] = [
    { label: "Ritaglia", icon: Crop, run: () => work.startCrop(id) },
    { label: "Gira a sinistra", icon: RotateCcw, run: () => work.edit((c) => replaceElement(c, id, (e) => turnQuarter(e, -1))) },
    { label: "Gira a destra", icon: RotateCw, run: () => work.edit((c) => replaceElement(c, id, (e) => turnQuarter(e, 1))) },
    { label: "Porta avanti", icon: BringToFront, group: true, disabled: at === elements.length - 1, run: () => work.edit((c) => stepForward(c, id)) },
    { label: "Porta dietro", icon: SendToBack, disabled: at === 0, run: () => work.edit((c) => stepBackward(c, id)) },
    { label: "Duplica", icon: Copy, run: () => work.duplicate(id) },
    { label: "Togli dal foglio", icon: ImageMinus, keys: "Canc", danger: true, group: true, run: () => onRemove(element) },
  ];
  return (
    <span className={css({ position: "absolute", zIndex: 4, pointerEvents: "auto" })} style={dotsPlace(element, sheet, scale)}>
      <ActionMenu label={`Azioni per ${name}`} actions={actions} className={dots} />
    </span>
  );
}

const dots = css(dotsRaw, { w: "30px", h: "30px" });
