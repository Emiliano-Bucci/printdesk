// Un foglio composto: il modello e la sua geometria. Tutto in millimetri sul foglio, con l'origine in alto a
// sinistra; gli angoli in gradi, in senso orario. Solo funzioni pure: chi non cambia niente restituisce quello
// che ha ricevuto, così annulla e ripeti (history.ts) non registrano passi vuoti.
import type { Rect, Size } from "./crop";
import type { Point } from "./edges";

/** Un elemento sul foglio: una pagina di un file, con il centro, la misura prima della rotazione e l'angolo */
export interface Placed {
  id: string;
  /** Che cosa è: oggi solo la pagina di un file (o una foto) */
  kind: "page";
  /** Il file da cui viene */
  source: string;
  /** La pagina del file, da 1 */
  page: number;
  cx: number;
  cy: number;
  width: number;
  height: number;
  angle: number;
  /**
   * La parte della pagina che si vede, in frazioni dei suoi lati (da 0 a 1) e
   * prima della rotazione; senza, si vede intera. Centro e misura sono quelli
   * di questa parte. Si cambia con elementCrop.ts
   */
  crop?: Rect;
}

export interface CompositionSheet {
  id: string;
  /** Dal più in fondo al più in cima */
  elements: readonly Placed[];
}

export interface Composition {
  /** La carta, con i lati come li dà la stampante (in verticale) */
  paper: Size & { media: string };
  landscape: boolean;
  sheets: readonly CompositionSheet[];
}

/** Quanti fogli al massimo, come l'archivio (compositions.rs) */
export const MAX_SHEETS = 100;
/** Il lato più corto a cui si può ridurre un elemento */
export const MIN_SIDE_MM = 5;
/** Di quanto si sposta una copia, per vederla sopra l'originale */
const COPY_OFFSET_MM = 5;
/** Meno di così non è uscire dal foglio: è l'arrotondamento dei calcoli */
const TOLERANCE_MM = 0.01;

/** Il foglio nel verso scelto */
export const sheetSize = ({ paper, landscape }: Pick<Composition, "paper" | "landscape">): Size =>
  landscape ? { width: paper.height, height: paper.width } : { width: paper.width, height: paper.height };

// ——— La geometria di un elemento ———

export type Corner = "nw" | "ne" | "se" | "sw";

/** Da che parte del centro sta ogni angolo, prima della rotazione */
const SIDES: Record<Corner, readonly [x: number, y: number]> = { nw: [-1, -1], ne: [1, -1], se: [1, 1], sw: [-1, 1] };

/** Il vettore (x, y) girato di `angle` gradi in senso orario */
export function turned(x: number, y: number, angle: number): Point {
  const t = (angle * Math.PI) / 180;
  return { x: x * Math.cos(t) - y * Math.sin(t), y: x * Math.sin(t) + y * Math.cos(t) };
}

function cornerAt(e: Placed, [sx, sy]: readonly [number, number]): Point {
  const v = turned((sx * e.width) / 2, (sy * e.height) / 2, e.angle);
  return { x: e.cx + v.x, y: e.cy + v.y };
}

/** I quattro angoli sul foglio; "nw" è quello in alto a sinistra prima della rotazione */
export const corners = (e: Placed): Record<Corner, Point> => ({
  nw: cornerAt(e, SIDES.nw),
  ne: cornerAt(e, SIDES.ne),
  se: cornerAt(e, SIDES.se),
  sw: cornerAt(e, SIDES.sw),
});

/** Il rettangolo prima della rotazione: le misure e la posizione del pannello Elemento */
export const frame = (e: Placed): Rect => ({ x: e.cx - e.width / 2, y: e.cy - e.height / 2, width: e.width, height: e.height });

/** L'ingombro sul foglio, rotazione compresa */
export function bounds(e: Placed): Rect {
  const t = (e.angle * Math.PI) / 180;
  const cos = Math.abs(Math.cos(t));
  const sin = Math.abs(Math.sin(t));
  const width = e.width * cos + e.height * sin;
  const height = e.width * sin + e.height * cos;
  return { x: e.cx - width / 2, y: e.cy - height / 2, width, height };
}

type Geometry = Pick<Placed, "cx" | "cy" | "width" | "height" | "angle">;

/**
 * L'elemento con la geometria nuova. Resta lo stesso oggetto se non cambia
 * niente, a meno degli arrotondamenti, o se un numero non è valido (un conto
 * con il foglio non ancora misurato): non si salva una posizione che non c'è.
 */
function withGeometry(e: Placed, change: Partial<Geometry>): Placed {
  const entries = Object.entries(change) as [keyof Geometry, number][];
  if (!entries.every(([, value]) => Number.isFinite(value))) return e;
  return entries.some(([key, value]) => Math.abs(value - e[key]) > 1e-9) ? { ...e, ...change } : e;
}

export const moveElement = (e: Placed, dx: number, dy: number): Placed => withGeometry(e, { cx: e.cx + dx, cy: e.cy + dy });

/** Le misure senza scendere sotto la minima; chi è già più piccolo può restare com'è */
function atLeast(e: Placed, size: Size, locked: boolean): Size {
  if (!locked) {
    return {
      width: Math.max(size.width, Math.min(e.width, MIN_SIDE_MM)),
      height: Math.max(size.height, Math.min(e.height, MIN_SIDE_MM)),
    };
  }
  const scale = Math.max(size.width / e.width, Math.min(1, MIN_SIDE_MM / Math.min(e.width, e.height)));
  return { width: e.width * scale, height: e.height * scale };
}

/**
 * L'elemento ridimensionato portando un angolo in `to`: quello opposto resta
 * dov'è. Con le proporzioni bloccate conta quanto `to` avanza sulla diagonale;
 * libere, l'angolo va proprio lì. Sotto la misura minima si ferma, senza rovesciarsi.
 */
export function resizeFromCorner(e: Placed, corner: Corner, to: Point, locked: boolean): Placed {
  const [sx, sy] = SIDES[corner];
  const still = cornerAt(e, [-sx, -sy]);
  // Dall'angolo fermo al mouse, lungo i lati dell'elemento
  const v = turned(to.x - still.x, to.y - still.y, -e.angle);
  const free = { width: v.x * sx, height: v.y * sy };
  const scale = (free.width * e.width + free.height * e.height) / (e.width ** 2 + e.height ** 2);
  const { width, height } = atLeast(e, locked ? { width: e.width * scale, height: e.height * scale } : free, locked);
  const half = turned((sx * width) / 2, (sy * height) / 2, e.angle);
  return withGeometry(e, { width, height, cx: still.x + half.x, cy: still.y + half.y });
}

/** Una misura scritta nel pannello: la posizione del pannello (frame) non cambia */
export function resizeTo(e: Placed, size: { width: number } | { height: number }, locked: boolean): Placed {
  const [value, before] = "width" in size ? [size.width, e.width] : [size.height, e.height];
  if (!Number.isFinite(value) || value <= 0) return e;
  const scale = value / before;
  const wanted = {
    width: locked || "width" in size ? e.width * scale : e.width,
    height: locked || "height" in size ? e.height * scale : e.height,
  };
  const { width, height } = atLeast(e, wanted, locked);
  const { x, y } = frame(e);
  return withGeometry(e, { width, height, cx: x + width / 2, cy: y + height / 2 });
}

/** Lo stesso angolo fra -180 (escluso) e 180 */
export function normalizeAngle(angle: number): number {
  // Già al suo posto: rifare il conto ne cambierebbe le ultime cifre
  if (angle > -180 && angle <= 180) return angle + 0;
  const a = ((angle % 360) + 360) % 360;
  return a > 180 ? a - 360 : a;
}

export const rotateTo = (e: Placed, angle: number): Placed => withGeometry(e, { angle: normalizeAngle(angle) });

/** Un quarto di giro: 1 a destra (in senso orario), -1 a sinistra */
export const turnQuarter = (e: Placed, turn: 1 | -1): Placed => rotateTo(e, e.angle + turn * 90);

/** L'angolo per cui la maniglia di rotazione, che sta sopra l'elemento, punta verso `to` */
export const angleTo = (e: Placed, to: Point): number =>
  normalizeAngle((Math.atan2(to.x - e.cx, e.cy - to.y) * 180) / Math.PI);

// ——— L'elemento e l'area stampabile ———

export interface Outside {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Di quanti millimetri l'elemento esce dall'area, lato per lato; 0 dove non esce */
export function outside(e: Placed, area: Rect): Outside {
  const b = bounds(e);
  const over = (mm: number) => (mm > TOLERANCE_MM ? mm : 0);
  return {
    left: over(area.x - b.x),
    top: over(area.y - b.y),
    right: over(b.x + b.width - (area.x + area.width)),
    bottom: over(b.y + b.height - (area.y + area.height)),
  };
}

export const isOutside = (e: Placed, area: Rect): boolean => Object.values(outside(e, area)).some((mm) => mm > 0);

/** Per quanto moltiplicare l'elemento perché il suo ingombro riempia l'area senza uscirne */
function scaleToFit(e: Placed, area: Rect): number {
  const b = bounds(e);
  return Math.min(area.width / b.width, area.height / b.height);
}

const scaledBy = (e: Placed, by: number): Size => ({ width: e.width * by, height: e.height * by });

/** Riporta dentro: lo spostamento più piccolo, e più piccolo solo se non ci sta */
export function bringInside(e: Placed, area: Rect): Placed {
  if (!isOutside(e, area)) return e;
  const fits = withGeometry(e, scaledBy(e, Math.min(1, scaleToFit(e, area))));
  const o = outside(fits, area);
  return moveElement(fits, o.left - o.right, o.top - o.bottom);
}

export const centerOn = (e: Placed, sheet: Size): Placed => withGeometry(e, { cx: sheet.width / 2, cy: sheet.height / 2 });

/** Il più grande che sta nell'area, in mezzo, con le sue proporzioni e la sua rotazione */
export const fillArea = (e: Placed, area: Rect): Placed =>
  withGeometry(e, { ...scaledBy(e, scaleToFit(e, area)), cx: area.x + area.width / 2, cy: area.y + area.height / 2 });

/** Un elemento nuovo in mezzo all'area, girato di `angle`, alla sua misura vera se ci sta, se no il più grande che ci sta */
export function placeNew(source: Pick<Placed, "id" | "source" | "page">, size: Size, area: Rect, angle = 0): Placed {
  const e: Placed = { kind: "page", ...source, cx: area.x + area.width / 2, cy: area.y + area.height / 2, ...size, angle: normalizeAngle(angle) };
  return withGeometry(e, scaledBy(e, Math.min(1, scaleToFit(e, area))));
}

/** Una pagina da mettere sul foglio, con la sua misura vera prima della rotazione */
export type NewElement = Pick<Placed, "id" | "source" | "page"> & Size & { angle?: number };

/** Lo spazio fra due elementi messi insieme */
const GAP_MM = 5;
/** Una striscia più stretta non è un posto dove mettere qualcosa */
const MIN_ROOM_MM = 25;

const covered = (elements: readonly Placed[]) => elements.reduce((n, e) => n + e.width * e.height, 0);

/** In righe e colonne, ognuno in mezzo alla sua casella: le colonne con cui restano più grandi */
function inGrid(items: readonly NewElement[], area: Rect): Placed[] {
  let best: Placed[] = [];
  for (let cols = 1; cols <= items.length; cols++) {
    const rows = Math.ceil(items.length / cols);
    const width = (area.width - GAP_MM * (cols - 1)) / cols;
    const height = (area.height - GAP_MM * (rows - 1)) / rows;
    if (width <= 0 || height <= 0) continue;
    const placed = items.map(({ id, source, page, angle, ...size }, i) => {
      const cell = { x: area.x + (i % cols) * (width + GAP_MM), y: area.y + Math.floor(i / cols) * (height + GAP_MM), width, height };
      return placeNew({ id, source, page }, size, cell, angle);
    });
    if (covered(placed) > covered(best) + 1e-6) best = placed;
  }
  return best;
}

/**
 * Elementi nuovi sul foglio, senza che si coprano fra loro. Se c'è già
 * qualcosa (`there`) si mettono accanto; dove verrebbero troppo piccoli stanno
 * sopra, e li si sposta. Con `trueSize`, accanto solo se restano grandi come
 * sono: una scansione non si rimpicciolisce per farle posto.
 */
export function arrangeNew(items: readonly NewElement[], area: Rect, there: readonly Placed[] = [], trueSize = false): Placed[] {
  const whole = inGrid(items, area);
  if (there.length === 0) return whole;
  const boxes = there.map(bounds);
  const left = Math.min(...boxes.map((b) => b.x)) - GAP_MM;
  const top = Math.min(...boxes.map((b) => b.y)) - GAP_MM;
  const right = Math.max(...boxes.map((b) => b.x + b.width)) + GAP_MM;
  const bottom = Math.max(...boxes.map((b) => b.y + b.height)) + GAP_MM;
  const end = { x: area.x + area.width, y: area.y + area.height };
  const rooms: Rect[] = [
    { ...area, y: Math.max(bottom, area.y), height: end.y - Math.max(bottom, area.y) },
    { ...area, height: Math.min(top, end.y) - area.y },
    { ...area, x: Math.max(right, area.x), width: end.x - Math.max(right, area.x) },
    { ...area, width: Math.min(left, end.x) - area.x },
  ];
  let best: Placed[] = [];
  for (const room of rooms) {
    if (room.width < MIN_ROOM_MM || room.height < MIN_ROOM_MM) continue;
    const placed = inGrid(items, room);
    if (covered(placed) > covered(best) + 1e-6) best = placed;
  }
  // Metà lato, un quarto della superficie: meno di così non conviene
  const natural = trueSize && whole.every((e, i) => e.width >= items[i].width - 1e-6);
  return covered(best) >= covered(whole) * (natural ? 1 - 1e-6 : 1 / 4) ? best : whole;
}

// ——— I fogli ———

export const startComposition = (paper: Composition["paper"], sheetId: string): Composition => ({
  paper,
  landscape: false,
  sheets: [{ id: sheetId, elements: [] }],
});

/** Un foglio vuoto subito dopo `after` */
export function addSheet(c: Composition, id: string, after: string): Composition {
  if (c.sheets.length >= MAX_SHEETS) return c;
  const at = c.sheets.findIndex((s) => s.id === after);
  const place = at < 0 ? c.sheets.length : at + 1;
  return { ...c, sheets: [...c.sheets.slice(0, place), { id, elements: [] }, ...c.sheets.slice(place)] };
}

/** L'ultimo foglio rimasto non si toglie */
export function removeSheet(c: Composition, id: string): Composition {
  const sheets = c.sheets.filter((s) => s.id !== id);
  return sheets.length === 0 || sheets.length === c.sheets.length ? c : { ...c, sheets };
}

/** Il foglio al posto `to` (da 0) */
export function moveSheet(c: Composition, id: string, to: number): Composition {
  const from = c.sheets.findIndex((s) => s.id === id);
  const place = Math.max(0, Math.min(c.sheets.length - 1, to));
  if (from < 0 || from === place) return c;
  const sheets = c.sheets.filter((s) => s.id !== id);
  sheets.splice(place, 0, c.sheets[from]);
  return { ...c, sheets };
}

/** Un'altra carta, per tutti i fogli: gli elementi restano dove sono */
export function setPaper(c: Composition, paper: Composition["paper"]): Composition {
  const same = paper.media === c.paper.media && paper.width === c.paper.width && paper.height === c.paper.height;
  return same ? c : { ...c, paper };
}

export const setLandscape = (c: Composition, landscape: boolean): Composition => (c.landscape === landscape ? c : { ...c, landscape });

/** I file che la composizione usa */
export const usedSources = (c: Composition): Set<string> => new Set(c.sheets.flatMap((s) => s.elements.map((e) => e.source)));

/** Dove arriva la stampante sul foglio al posto `index` (da 0): un retro capovolto ha i margini scambiati */
export type AreaOf = (index: number) => Rect;

/** Riporta dentro l'area del suo foglio ogni elemento che ne esce */
export function bringAllInside(c: Composition, areaOf: AreaOf): Composition {
  const out = c.sheets.map((s, i) => s.elements.some((e) => isOutside(e, areaOf(i))));
  if (!out.includes(true)) return c;
  return {
    ...c,
    sheets: c.sheets.map((s, i) => (out[i] ? { ...s, elements: s.elements.map((e) => bringInside(e, areaOf(i))) } : s)),
  };
}

// ——— Gli elementi nella composizione ———

/** Gli elementi in cima al foglio `sheetId` */
export function addElements(c: Composition, sheetId: string, added: readonly Placed[]): Composition {
  const n = c.sheets.findIndex((s) => s.id === sheetId);
  if (n < 0 || added.length === 0) return c;
  const sheet = c.sheets[n];
  return { ...c, sheets: replaceAt(c.sheets, n, { ...sheet, elements: [...sheet.elements, ...added] }) };
}

/**
 * Un elemento per foglio, ognuno da solo, dopo `sheetId`; il primo va su
 * quello se è vuoto. `newId` dà gli id ai fogli nuovi. Null se i fogli
 * diventerebbero troppi.
 */
export function addOnePerSheet(c: Composition, sheetId: string, items: readonly NewElement[], areaOf: AreaOf, newId: () => string): Composition | null {
  const n = c.sheets.findIndex((s) => s.id === sheetId);
  if (n < 0 || items.length === 0) return c;
  const reuse = c.sheets[n].elements.length === 0;
  if (c.sheets.length + items.length - (reuse ? 1 : 0) > MAX_SHEETS) return null;
  const from = reuse ? n : n + 1;
  const added = items.map((item, i) => ({ id: reuse && i === 0 ? sheetId : newId(), elements: arrangeNew([item], areaOf(from + i)) }));
  return { ...c, sheets: [...c.sheets.slice(0, from), ...added, ...c.sheets.slice(n + 1)] };
}

const replaceAt = <T>(items: readonly T[], index: number, item: T): T[] => items.map((x, i) => (i === index ? item : x));

/** Cambia gli elementi del foglio che contiene `id`; gli altri fogli restano gli stessi */
function editSheet(
  c: Composition,
  id: string,
  edit: (elements: readonly Placed[], index: number) => readonly Placed[],
): Composition {
  for (const [n, sheet] of c.sheets.entries()) {
    const index = sheet.elements.findIndex((e) => e.id === id);
    if (index < 0) continue;
    const elements = edit(sheet.elements, index);
    return elements === sheet.elements ? c : { ...c, sheets: replaceAt(c.sheets, n, { ...sheet, elements }) };
  }
  return c;
}

export const replaceElement = (c: Composition, id: string, change: (e: Placed) => Placed): Composition =>
  editSheet(c, id, (elements, i) => {
    const next = change(elements[i]);
    return next === elements[i] ? elements : replaceAt(elements, i, next);
  });

/**
 * Un passo di un gesto: l'elemento `id` diventa `next`, il resto è quello di
 * adesso (`now`), anche se è cambiato a gesto cominciato (un file aggiunto, la
 * carta della stampante). Se non è cambiato altro si parte da `before`, com'era
 * all'inizio: tornando al punto di partenza torna lo stesso oggetto.
 */
export function gestureStep(now: Composition, before: Composition, id: string, next: Placed): Composition {
  const untouched =
    now.paper === before.paper &&
    now.landscape === before.landscape &&
    now.sheets.length === before.sheets.length &&
    now.sheets.every((s, i) => {
      const was = before.sheets[i];
      return (
        s === was ||
        (s.id === was.id && s.elements.length === was.elements.length && s.elements.every((e, k) => e === was.elements[k] || (e.id === id && was.elements[k].id === id)))
      );
    });
  return replaceElement(untouched ? before : now, id, () => next);
}

export const removeElement = (c: Composition, id: string): Composition =>
  editSheet(c, id, (elements, i) => elements.filter((_, k) => k !== i));

/** Una copia subito sopra l'originale, un po' spostata */
export const duplicateElement = (c: Composition, id: string, copyId: string): Composition =>
  editSheet(c, id, (elements, i) => [
    ...elements.slice(0, i + 1),
    { ...moveElement(elements[i], COPY_OFFSET_MM, COPY_OFFSET_MM), id: copyId },
    ...elements.slice(i + 1),
  ]);

/** Scambia l'elemento con quello subito sopra (1) o subito sotto (-1), se c'è */
const step = (c: Composition, id: string, by: 1 | -1): Composition =>
  editSheet(c, id, (elements, i) => {
    const other = elements[i + by];
    return other ? replaceAt(replaceAt(elements, i, other), i + by, elements[i]) : elements;
  });

export const stepForward = (c: Composition, id: string): Composition => step(c, id, 1);
export const stepBackward = (c: Composition, id: string): Composition => step(c, id, -1);
