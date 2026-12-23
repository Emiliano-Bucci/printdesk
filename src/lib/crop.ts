// La geometria del ritaglio, in pixel dell'immagine della pagina (origine in alto a sinistra):
// rotazione di 90°, proporzioni fisse, raddrizzamento entro ±15° e misure in millimetri.

export interface Size {
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Turn = "right" | "left";
export type Ratio = "free" | "a4" | "10x15" | "1:1";

/** Il raddrizzamento massimo, in gradi, da una parte e dall'altra */
export const MAX_STRAIGHTEN = 15;

const A4_MM: Size = { width: 210, height: 297 };
/** Quanti millimetri di scarto per dire "quasi A4" */
const NEAR_A4_MM = 5;
const MM_PER_INCH = 25.4;

/** Le proporzioni in verticale (larghezza / altezza, minore di 1 o uguale) */
const PORTRAIT: Record<Exclude<Ratio, "free">, number> = {
  a4: A4_MM.width / A4_MM.height,
  "10x15": 100 / 150,
  "1:1": 1,
};

/**
 * La pagina ruotata di 90° (a destra = in senso orario) e il rettangolo nella stessa zona del foglio.
 * A destra il punto (x, y) va in (H - y, x); a sinistra in (y, W - x).
 */
export function rotate90(page: Size, rect: Rect, turn: Turn): { page: Size; rect: Rect } {
  const rotated: Size = { width: page.height, height: page.width };
  const size = { width: rect.height, height: rect.width };
  if (turn === "right") {
    return { page: rotated, rect: { x: page.height - (rect.y + rect.height), y: rect.x, ...size } };
  }
  return { page: rotated, rect: { x: rect.y, y: page.width - (rect.x + rect.width), ...size } };
}

/** Il rettangolo tagliato ai bordi della pagina */
function clip(page: Size, rect: Rect): Rect {
  const x = Math.min(Math.max(rect.x, 0), page.width);
  const y = Math.min(Math.max(rect.y, 0), page.height);
  const right = Math.min(Math.max(rect.x + rect.width, x), page.width);
  const bottom = Math.min(Math.max(rect.y + rect.height, y), page.height);
  return { x, y, width: right - x, height: bottom - y };
}

/** La proporzione (larghezza / altezza) nel verso del rettangolo: in orizzontale se è più largo che alto */
export const ratioIn = (box: Size, ratio: Exclude<Ratio, "free">): number =>
  box.width > box.height ? 1 / PORTRAIT[ratio] : PORTRAIT[ratio];

/** Il più grande con la proporzione `target` (larghezza / altezza) che sta nel rettangolo, in mezzo */
export function fitRatio(box: Rect, target: number): Rect {
  const fitsWidth = box.width / box.height <= target;
  const width = fitsWidth ? box.width : box.height * target;
  const height = fitsWidth ? box.width / target : box.height;
  return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height };
}

/**
 * Il rettangolo più grande con la proporzione scelta che sta nel rettangolo di prima (tagliato alla pagina),
 * centrato su di lui, in orizzontale se lui è più largo che alto, altrimenti in verticale. "free" lo lascia com'è.
 */
export function applyRatio(page: Size, rect: Rect, ratio: Ratio): Rect {
  if (ratio === "free") return rect;
  const box = clip(page, rect);
  if (box.width <= 0 || box.height <= 0) return box;
  return fitRatio(box, ratioIn(box, ratio));
}

/**
 * L'angolo fermato a ±15° e il rettangolo che, ruotato di quell'angolo attorno al suo centro, sta nella pagina:
 * se esce, si rimpicciolisce attorno al centro, con le stesse proporzioni, quanto basta.
 */
export function straighten(page: Size, rect: Rect, angle: number): { angle: number; rect: Rect } {
  const clamped = Number.isFinite(angle) ? Math.min(MAX_STRAIGHTEN, Math.max(-MAX_STRAIGHTEN, angle)) : 0;
  const t = (Math.abs(clamped) * Math.PI) / 180;
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  // le semi-estensioni del rettangolo ruotato, in orizzontale e in verticale
  const ex = (rect.width / 2) * Math.cos(t) + (rect.height / 2) * Math.sin(t);
  const ey = (rect.width / 2) * Math.sin(t) + (rect.height / 2) * Math.cos(t);
  const room = (space: number, extent: number) => (extent > 0 ? space / extent : Infinity);
  const scale = Math.max(
    0,
    Math.min(1, room(cx, ex), room(page.width - cx, ex), room(cy, ey), room(page.height - cy, ey)),
  );
  if (scale === 1) return { angle: clamped, rect };
  const width = rect.width * scale;
  const height = rect.height * scale;
  return { angle: clamped, rect: { x: cx - width / 2, y: cy - height / 2, width, height } };
}

/** Larghezza e altezza in millimetri arrotondati, alla risoluzione data, e se sono quasi un A4 (in un verso o nell'altro) */
export function measureMm(rect: Rect, dpi: number): { width: number; height: number; nearA4: boolean } {
  const mm = (px: number) => (dpi > 0 ? Math.round((px / dpi) * MM_PER_INCH) : 0);
  const width = mm(rect.width);
  const height = mm(rect.height);
  const near = (w: number, h: number) =>
    Math.abs(w - A4_MM.width) <= NEAR_A4_MM && Math.abs(h - A4_MM.height) <= NEAR_A4_MM;
  return { width, height, nearA4: near(width, height) || near(height, width) };
}
