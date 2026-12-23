// I gesti sul foglio: spostare un elemento, ridimensionarlo da un angolo, girarlo. Ogni passo si calcola da com'era
// tutto all'inizio, così un gesto è un passo solo della storia e tornando al punto di partenza non resta niente.
import { useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import { angleTo, corners, gestureStep, moveElement, rotateTo, sheetSize, type Composition, type Corner, type Placed } from "../../lib/composition";
import type { Rect } from "../../lib/crop";
import type { Point } from "../../lib/edges";
import { dragHandle, handleAt, ratioValue, slidePage, type Handle } from "../../lib/elementCrop";
import { SNAP_PX, snapAngle, snapCorner, snapMove, snapTargets, type Guide, type Snapped, type Targets } from "../../lib/guides";
import type { CompositionState } from "../../lib/useComposition";

export type Grip = { kind: "move" } | { kind: "resize"; corner: Corner } | { kind: "rotate" } | { kind: "crop"; handle: Handle } | { kind: "slide" };

/** Si sta ritagliando: il gesto cambia la bozza (work.cropping), non la composizione */
const isCrop = ({ kind }: Grip) => kind === "crop" || kind === "slide";

/** Meno di così è un clic, non un trascinamento: l'elemento non si muove */
const START_PX = 3;

interface Drag {
  pointer: number;
  grip: Grip;
  from: Point;
  /** Dove si è premuto, in millimetri sul foglio */
  fromMm: Point;
  id: string;
  /** Com'era tutto al primo movimento; null se è ancora un clic */
  start: Start | null;
}

interface Start {
  element: Placed;
  before: Composition;
  targets: Targets;
  name: string;
}

export interface SheetGestures {
  /** Che cosa si sta facendo, e le linee toccate; null se non si trascina */
  active: { kind: Grip["kind"]; guides: readonly Guide[] } | null;
  /** Gli eventi di una parte che si trascina */
  grab: (e: Placed, grip: Grip) => {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
    onMouseDown: (e: ReactMouseEvent<HTMLElement>) => void;
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void;
    onLostPointerCapture: (e: ReactPointerEvent<HTMLElement>) => void;
  };
  /** Si sta premendo su un elemento, anche se non si è ancora mosso */
  held: () => boolean;
  /** Lascia tutto com'era prima del gesto */
  cancel: () => void;
}

export function useSheetGestures(
  work: CompositionState,
  sheet: RefObject<HTMLElement | null>,
  { scale, area, locked }: { scale: number; area: Rect | null; locked: boolean },
): SheetGestures {
  const drag = useRef<Drag | null>(null);
  const count = useRef(0);
  const [active, setActive] = useState<SheetGestures["active"]>(null);

  const toMm = (e: { clientX: number; clientY: number }): Point => {
    const box = sheet.current?.getBoundingClientRect();
    return { x: (e.clientX - (box?.left ?? 0)) / scale, y: (e.clientY - (box?.top ?? 0)) / scale };
  };

  const down = (element: Placed, grip: Grip) => (e: ReactPointerEvent<HTMLElement>) => {
    // Ctrl+clic è il clic destro del Mac
    if (e.button !== 0 || e.ctrlKey || drag.current) return;
    // Il fuoco si sposta da qui, non dal browser (onMouseDown): WebKit non lo dà ai pulsanti. Un campo aperto vale prima del gesto
    e.stopPropagation();
    if (grip.kind === "move" || isCrop(grip)) e.currentTarget.focus({ preventScroll: true });
    else (document.activeElement as HTMLElement | null)?.blur();
    work.choose(element.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointer: e.pointerId, grip, from: { x: e.clientX, y: e.clientY }, fromMm: toMm(e), id: element.id, start: null };
  };

  /** Al primo movimento, non premendo: uscendo da un campo può essere appena cambiata una misura */
  const begin = (d: Drag): Start | null => {
    const element = isCrop(d.grip) ? work.cropping?.element : work.sheet.elements.find((e) => e.id === d.id);
    if (!element) return null;
    const size = sheetSize(work.composition);
    const others = work.sheet.elements.filter((e) => e.id !== d.id);
    return {
      element,
      before: work.composition,
      targets: snapTargets(size, area ?? { x: 0, y: 0, ...size }, others),
      name: `${d.grip.kind}-${++count.current}`,
    };
  };

  const at = ({ grip, fromMm }: Drag, { element, targets }: Start, e: ReactPointerEvent): Snapped => {
    const now = toMm(e);
    // Con Cmd non si aggancia
    const tolerance = e.metaKey ? 0 : SNAP_PX / scale;
    switch (grip.kind) {
      case "move": {
        const moved = moveElement(element, now.x - fromMm.x, now.y - fromMm.y);
        return snapMove(moved, targets, tolerance);
      }
      case "resize": {
        // L'angolo segue il mouse da dove lo si è preso, non salta sotto il puntatore
        const corner = corners(element)[grip.corner];
        const to = { x: corner.x + now.x - fromMm.x, y: corner.y + now.y - fromMm.y };
        return snapCorner(element, grip.corner, to, locked || e.shiftKey, targets, tolerance);
      }
      case "rotate": {
        const angle = element.angle + angleTo(element, now) - angleTo(element, fromMm);
        return { element: rotateTo(element, snapAngle(angle, { steps: e.shiftKey, free: e.metaKey })), guides: [] };
      }
      case "crop": {
        const from = handleAt(element, grip.handle);
        const to = { x: from.x + now.x - fromMm.x, y: from.y + now.y - fromMm.y };
        // Con Maiuscole restano le proporzioni che ha la cornice
        const ratio = ratioValue(element, work.cropping?.ratio ?? "free") ?? (e.shiftKey ? element.width / element.height : null);
        return { element: dragHandle(element, grip.handle, to, ratio), guides: [] };
      }
      case "slide":
        return { element: slidePage(element, now.x - fromMm.x, now.y - fromMm.y), guides: [] };
    }
  };

  const put = (d: Drag, start: Start, element: Placed) => {
    if (isCrop(d.grip)) work.editCrop(() => element);
    else work.edit((c) => gestureStep(c, start.before, d.id, element), start.name);
  };

  const move = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    // Il pulsante lasciato altrove (un'altra app): il gesto è finito
    if (!(e.buttons & 1)) return finish();
    if (!d.start && Math.hypot(e.clientX - d.from.x, e.clientY - d.from.y) < START_PX) return;
    const start = (d.start ??= begin(d));
    if (!start) return;
    const { element, guides } = at(d, start, e);
    // Subito: React rimanda i movimenti a dopo il disegno, e l'elemento resterebbe indietro di un fotogramma
    flushSync(() => {
      put(d, start, element);
      setActive({ kind: d.grip.kind, guides });
    });
  };

  const finish = () => {
    drag.current = null;
    setActive(null);
    work.endGesture();
  };
  const end = (e: ReactPointerEvent<HTMLElement>) => {
    if (drag.current?.pointer === e.pointerId) finish();
  };
  const cancel = () => {
    const d = drag.current;
    if (!d) return;
    const { start } = d;
    if (start) put(d, start, start.element);
    finish();
  };

  return {
    active,
    grab: (element, grip) => ({
      onPointerDown: down(element, grip),
      // Non su pointerdown: toglierebbe il mousedown a chi si chiude con un clic fuori (la pillola)
      onMouseDown: (e) => e.preventDefault(),
      onPointerMove: move,
      onPointerUp: end,
      // Il sistema ha interrotto il gesto: non era voluto
      onPointerCancel: cancel,
      onLostPointerCapture: end,
    }),
    held: () => drag.current !== null,
    cancel,
  };
}
