// Il ritaglio di un elemento del foglio (Placed.crop). La pagina intera resta ferma, della sua misura, e si sceglie
// quale parte se ne vede: quello che resta non cambia misura né posto, e quello che va via si può riprendere.
import { MIN_SIDE_MM, turned, type Placed } from "./composition";
import { fitRatio, ratioIn, type Rect } from "./crop";
import type { Point } from "./edges";

export const WHOLE: Rect = { x: 0, y: 0, width: 1, height: 1 };
/** Meno di così, in frazioni della pagina, è un arrotondamento */
const SAME = 1e-9;

/** Una maniglia della cornice: da che parte del centro sta, prima della rotazione. Un lato ha uno zero */
export type Handle = readonly [x: -1 | 0 | 1, y: -1 | 0 | 1];
/** "original": le proporzioni della pagina intera com'è adesso sul foglio */
export type CropRatio = "free" | "original" | "10x15" | "1:1";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Dentro la pagina anche nell'ultima cifra: l'archivio rifiuta un ritaglio che ne esce (compositions.rs) */
function inPage({ x, y, width, height }: Rect): Rect {
  const [left, top] = [clamp(x, 0, 1), clamp(y, 0, 1)];
  return { x: left, y: top, width: Math.min(width, 1 - left), height: Math.min(height, 1 - top) };
}

/** L'elemento con la pagina intera, dove starebbe senza ritaglio */
export function uncropped(e: Placed): Placed {
  const { crop, ...whole } = e;
  if (!crop) return e;
  const width = e.width / crop.width;
  const height = e.height / crop.height;
  const off = turned((0.5 - crop.x - crop.width / 2) * width, (0.5 - crop.y - crop.height / 2) * height, e.angle);
  return { ...whole, width, height, cx: e.cx + off.x, cy: e.cy + off.y };
}

/** La cornice in millimetri, dall'angolo in alto a sinistra della pagina intera */
function cropFrame(e: Placed): Rect {
  const { x, y } = e.crop ?? WHOLE;
  const page = uncropped(e);
  return { x: x * page.width, y: y * page.height, width: e.width, height: e.height };
}

/** L'elemento con un'altra cornice sulla stessa pagina, che non si muove; lo stesso oggetto se non cambia niente */
function withFrame(e: Placed, frame: Rect): Placed {
  if (!Object.values(frame).every(Number.isFinite)) return e;
  const page = uncropped(e);
  const crop = inPage({ x: frame.x / page.width, y: frame.y / page.height, width: frame.width / page.width, height: frame.height / page.height });
  const same = (other: Rect) => (["x", "y", "width", "height"] as const).every((k) => Math.abs(crop[k] - other[k]) < SAME);
  if (same(e.crop ?? WHOLE)) return e;
  if (same(WHOLE)) return page;
  const off = turned(frame.x + (frame.width - page.width) / 2, frame.y + (frame.height - page.height) / 2, e.angle);
  return { ...page, width: frame.width, height: frame.height, cx: page.cx + off.x, cy: page.cy + off.y, crop };
}

/** Quanto valgono le proporzioni scelte (larghezza / altezza) nel verso della cornice; null se sono libere */
export function ratioValue(e: Placed, ratio: CropRatio): number | null {
  if (ratio === "free") return null;
  if (ratio !== "original") return ratioIn(e, ratio);
  const page = uncropped(e);
  return page.width / page.height;
}

/** Dove sta una maniglia sul foglio */
export function handleAt(e: Placed, [hx, hy]: Handle): Point {
  const v = turned((hx * e.width) / 2, (hy * e.height) / 2, e.angle);
  return { x: e.cx + v.x, y: e.cy + v.y };
}

/** Le misure con la proporzione `ratio` a partire dalla larghezza: mai sotto la minima, e soprattutto mai oltre `room` */
function sized(width: number, ratio: number, e: Placed, room: { width: number; height: number }) {
  const least = Math.max(Math.min(e.width, MIN_SIDE_MM), Math.min(e.height, MIN_SIDE_MM) * ratio);
  const w = Math.min(Math.max(width, least), room.width, room.height * ratio);
  return { width: w, height: w / ratio };
}

/**
 * La cornice con una maniglia portata in `to` (sul foglio): il lato o l'angolo
 * opposto resta dov'è. Non esce dalla pagina e non scende sotto la misura
 * minima. Con `ratio` (larghezza / altezza) le proporzioni restano quelle.
 */
export function dragHandle(e: Placed, [hx, hy]: Handle, to: Point, ratio: number | null = null): Placed {
  const page = uncropped(e);
  const f = cropFrame(e);
  const v = turned(to.x - page.cx, to.y - page.cy, -e.angle);
  const right = f.x + f.width;
  const bottom = f.y + f.height;
  // Quanto spazio c'è dal lato fermo al bordo della pagina, e quanto se ne chiede
  const room = { width: hx < 0 ? right : hx > 0 ? page.width - f.x : page.width, height: hy < 0 ? bottom : hy > 0 ? page.height - f.y : page.height };
  const wanted = {
    width: hx < 0 ? right - (v.x + page.width / 2) : hx > 0 ? v.x + page.width / 2 - f.x : f.width,
    height: hy < 0 ? bottom - (v.y + page.height / 2) : hy > 0 ? v.y + page.height / 2 - f.y : f.height,
  };
  const size = ratio
    ? // Da un angolo conta quanto si avanza sulla diagonale, da un lato quel lato
      sized(hx && hy ? ((wanted.width * ratio + wanted.height) * ratio) / (ratio ** 2 + 1) : hx ? wanted.width : wanted.height * ratio, ratio, e, room)
    : {
        width: clamp(wanted.width, Math.min(f.width, MIN_SIDE_MM), room.width),
        height: clamp(wanted.height, Math.min(f.height, MIN_SIDE_MM), room.height),
      };
  return withFrame(e, {
    ...size,
    // Il lato che non si trascina cresce dalle due parti, finché c'è pagina
    x: hx < 0 ? right - size.width : hx > 0 ? f.x : clamp(f.x + (f.width - size.width) / 2, 0, page.width - size.width),
    y: hy < 0 ? bottom - size.height : hy > 0 ? f.y : clamp(f.y + (f.height - size.height) / 2, 0, page.height - size.height),
  });
}

/** La pagina spostata dietro la cornice, che resta ferma sul foglio: finché la riempie */
export function slidePage(e: Placed, dx: number, dy: number): Placed {
  if (!e.crop) return e;
  const page = uncropped(e);
  const v = turned(dx, dy, -e.angle);
  const x = clamp(e.crop.x - v.x / page.width, 0, 1 - e.crop.width);
  const y = clamp(e.crop.y - v.y / page.height, 0, 1 - e.crop.height);
  if (!Number.isFinite(x + y) || (Math.abs(x - e.crop.x) < SAME && Math.abs(y - e.crop.y) < SAME)) return e;
  return { ...e, crop: inPage({ ...e.crop, x, y }) };
}

/** La cornice più grande con quelle proporzioni dentro quella di adesso */
export function cropToRatio(e: Placed, ratio: CropRatio): Placed {
  const value = ratioValue(e, ratio);
  return value ? withFrame(e, fitRatio(cropFrame(e), value)) : e;
}

/** Una misura scritta nel pannello: la cornice parte dallo stesso angolo, e si sposta solo se lì non ci sta */
export function cropToSize(e: Placed, size: { width: number } | { height: number }, ratio: number | null = null): Placed {
  const value = "width" in size ? size.width : size.height;
  if (!Number.isFinite(value) || value <= 0) return e;
  const page = uncropped(e);
  const f = cropFrame(e);
  const next = ratio
    ? sized("width" in size ? value : value * ratio, ratio, e, page)
    : {
        width: "width" in size ? clamp(value, Math.min(f.width, MIN_SIDE_MM), page.width) : f.width,
        height: "height" in size ? clamp(value, Math.min(f.height, MIN_SIDE_MM), page.height) : f.height,
      };
  return withFrame(e, { ...next, x: Math.min(f.x, page.width - next.width), y: Math.min(f.y, page.height - next.height) });
}

/** Lo stesso posto e la stessa parte, a meno dell'ultima cifra: tagliare e riprendere non è una modifica */
export function sameCrop(a: Placed, b: Placed): boolean {
  const all = (e: Placed) => [e.cx, e.cy, e.width, e.height, e.angle, ...Object.values(inPage(e.crop ?? WHOLE))];
  const other = all(b);
  return all(a).every((n, i) => Math.abs(n - other[i]) < 1e-6);
}
