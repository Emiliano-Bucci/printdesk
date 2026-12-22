// Le guide mentre si sposta, si ridimensiona o si gira un elemento: a che cosa si aggancia e quali linee
// mostrare. In millimetri sul foglio, come composition.ts; solo funzioni pure.
import { bounds, corners, moveElement, normalizeAngle, resizeFromCorner, type Corner, type Placed } from "./composition";
import type { Rect, Size } from "./crop";
import type { Point } from "./edges";

/** Entro quanti pixel a video si aggancia: chi chiama li porta in millimetri, con l'ingrandimento di adesso */
export const SNAP_PX = 6;
/** Entro quanti gradi la rotazione scatta all'angolo retto */
const RIGHT_ANGLE_DEG = 2;
/** Gli scatti della rotazione con Maiuscole */
const STEP_DEG = 15;

/** "x": una linea verticale, a quella distanza da sinistra; "y": una orizzontale, dall'alto */
export type Axis = "x" | "y";

/** Una linea a cui agganciarsi; con `of`, il bordo o il centro di un altro elemento */
interface Target {
  at: number;
  of?: Rect;
}

export type Targets = Record<Axis, readonly Target[]>;

export interface Guide {
  axis: Axis;
  at: number;
  /** Lo spazio fra i due elementi allineati, lungo la linea; `across`: dove scriverlo, sull'altro asse */
  gap?: { from: number; to: number; across: number };
}

export interface Snapped {
  element: Placed;
  guides: readonly Guide[];
}

const side = { x: "width", y: "height" } as const;
const across = { x: "y", y: "x" } as const;

/** Inizio, centro e fine di un rettangolo su un asse */
const lines = (r: Rect, axis: Axis) => [r[axis], r[axis] + r[side[axis]] / 2, r[axis] + r[side[axis]]];

/** Le linee del foglio, dell'area stampabile e degli altri elementi: si calcolano una volta, quando il gesto comincia */
export function snapTargets(sheet: Size, area: Rect, others: readonly Placed[]): Targets {
  const rects = others.map(bounds);
  // Prima gli altri elementi: a pari distanza vincono loro, che dicono anche lo spazio in mezzo
  const on = (axis: Axis): Target[] => [
    ...rects.flatMap((of) => lines(of, axis).map((at) => ({ at, of }))),
    ...lines({ x: 0, y: 0, ...sheet }, axis).map((at) => ({ at })),
    { at: area[axis] },
    { at: area[axis] + area[side[axis]] },
  ];
  return { x: on("x"), y: on("y") };
}

/** La linea più vicina a una di `from`, entro la tolleranza: di quanto spostarsi per arrivarci */
function nearest(from: readonly number[], targets: readonly Target[], tolerance: number): { by: number; target: Target } | null {
  let best: { by: number; target: Target } | null = null;
  for (const target of targets) {
    for (const line of from) {
      const by = target.at - line;
      if (Math.abs(by) <= tolerance && (!best || Math.abs(by) < Math.abs(best.by) - 1e-9)) best = { by, target };
    }
  }
  return best;
}

/**
 * La guida di una linea toccata. Più elementi possono stare sulla stessa
 * linea (una colonna di foto): la distanza è quella dal più vicino.
 */
function guideFor(axis: Axis, { at }: Target, targets: Targets, element: Placed): Guide {
  const b = bounds(element);
  const along = across[axis];
  let gap: Guide["gap"];
  for (const { at: line, of } of targets[axis]) {
    if (!of || Math.abs(line - at) > 1e-9) continue;
    const [first, second] = b[along] < of[along] ? [b, of] : [of, b];
    const from = first[along] + first[side[along]];
    const to = second[along];
    // Uno accanto all'altro, o sovrapposti: non c'è uno spazio da misurare
    if (to <= from) continue;
    if (!gap || to - from < gap.to - gap.from) gap = { from, to, across: b[axis] + b[side[axis]] / 2 };
  }
  return gap ? { axis, at, gap } : { axis, at };
}

/** L'elemento spostato, agganciato alle linee vicine: un asse per volta, `tolerance` 0 non aggancia */
export function snapMove(element: Placed, targets: Targets, tolerance: number): Snapped {
  if (tolerance <= 0) return { element, guides: [] };
  const b = bounds(element);
  const x = nearest(lines(b, "x"), targets.x, tolerance);
  const y = nearest(lines(b, "y"), targets.y, tolerance);
  const moved = moveElement(element, x?.by ?? 0, y?.by ?? 0);
  return {
    element: moved,
    guides: [...(x ? [guideFor("x", x.target, targets, moved)] : []), ...(y ? [guideFor("y", y.target, targets, moved)] : [])],
  };
}

/**
 * Ridimensiona da un angolo (resizeFromCorner) agganciando l'angolo trascinato.
 * Con le proporzioni bloccate conta una linea sola, quella che lo sposta meno.
 * Un elemento di traverso non ha lati lungo il foglio: non si aggancia.
 */
export function snapCorner(e: Placed, corner: Corner, to: Point, locked: boolean, targets: Targets, tolerance: number): Snapped {
  const plain = resizeFromCorner(e, corner, to, locked);
  if (tolerance <= 0 || e.angle % 90 !== 0) return { element: plain, guides: [] };
  const at = corners(plain)[corner];
  const still = { x: 2 * plain.cx - at.x, y: 2 * plain.cy - at.y };
  const hit = (axis: Axis) => {
    // Solo le linee dalla parte dell'angolo: oltre quello fermo l'elemento si rovescerebbe
    const ahead = targets[axis].filter((t) => (t.at - still[axis]) * (at[axis] - still[axis]) > 0);
    const found = nearest([at[axis]], ahead, tolerance);
    if (!found) return [];
    const { by, target } = found;
    const goal = { ...at, [axis]: target.at };
    // Lungo la diagonale: chi arriva sulla linea in un asse sposta anche l'altro
    const other = across[axis];
    if (locked) goal[other] += (by * (at[other] - still[other])) / (at[axis] - still[axis]);
    const moved = Math.hypot(goal.x - at.x, goal.y - at.y);
    // In un elemento lungo e stretto, pochi millimetri su un lato sono tanti sull'altro: troppi, non si aggancia
    return locked && moved > tolerance ? [] : [{ axis, target, goal, moved }];
  };
  let hits = [...hit("x"), ...hit("y")];
  if (hits.length === 0) return { element: plain, guides: [] };
  if (locked) hits = [hits.reduce((a, b) => (b.moved < a.moved ? b : a))];

  const goal = { ...at };
  if (locked) Object.assign(goal, hits[0].goal);
  else for (const h of hits) goal[h.axis] = h.goal[h.axis];
  const element = resizeFromCorner(e, corner, goal, locked);
  const reached = corners(element)[corner];
  // Alla misura minima l'angolo può non arrivarci: niente guida per una linea non toccata
  const touched = hits.filter((h) => Math.abs(reached[h.axis] - h.target.at) < 0.01);
  return { element, guides: touched.map((h) => guideFor(h.axis, h.target, targets, element)) };
}

/** L'angolo mentre si gira: `steps` (Maiuscole) di 15° in 15°, `free` (Cmd) proprio dov'è il mouse */
export function snapAngle(angle: number, { steps = false, free = false }: { steps?: boolean; free?: boolean } = {}): number {
  if (free) return normalizeAngle(angle);
  const right = Math.round(angle / 90) * 90;
  if (steps) return normalizeAngle(Math.round(angle / STEP_DEG) * STEP_DEG);
  return normalizeAngle(Math.abs(angle - right) <= RIGHT_ANGLE_DEG ? right : angle);
}
