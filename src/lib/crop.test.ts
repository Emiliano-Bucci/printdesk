import { expect, it } from "vitest";
import { applyRatio, measureMm, rotate90, straighten, type Rect } from "./crop";

// Contratto di crop.ts (lo fissano questi test):
// - le misure sono in pixel dell'immagine della pagina; `Rect` è { x, y, width, height }, con l'origine in alto a sinistra;
// - `rotate90(page, rect, "right" | "left")` → { page, rect }: la pagina ruotata di 90° (a destra = in senso orario)
//   e il rettangolo nella stessa zona del foglio;
// - `applyRatio(page, rect, "free" | "a4" | "10x15" | "1:1")` → Rect: il rettangolo più grande con quella proporzione
//   che sta nel rettangolo di prima, centrato su di lui (quindi dentro la pagina), in verticale o in orizzontale come lui;
//   "free" lo lascia com'è;
// - `straighten(page, rect, angle)` → { angle, rect }: l'angolo in gradi fermato a ±15°; se il rettangolo ruotato di
//   quell'angolo attorno al suo centro esce dalla pagina, il rettangolo rimpicciolito attorno al centro, con le stesse
//   proporzioni, quanto basta perché i quattro angoli stiano dentro;
// - `measureMm(rect, dpi)` → { width, height, nearA4 }: millimetri arrotondati, nearA4 se entro 5 mm da 210 × 297.

type Size = { width: number; height: number };

const PX = 0.5;

const expectRect = (actual: Rect, expected: Rect, tol = PX) => {
  expect(Math.abs(actual.x - expected.x), `x ${actual.x} invece di ${expected.x}`).toBeLessThanOrEqual(tol);
  expect(Math.abs(actual.y - expected.y), `y ${actual.y} invece di ${expected.y}`).toBeLessThanOrEqual(tol);
  expect(Math.abs(actual.width - expected.width), `larghezza ${actual.width} invece di ${expected.width}`).toBeLessThanOrEqual(tol);
  expect(Math.abs(actual.height - expected.height), `altezza ${actual.height} invece di ${expected.height}`).toBeLessThanOrEqual(tol);
};

const expectSize = (actual: Size, expected: Size) => {
  expect(Math.abs(actual.width - expected.width)).toBeLessThanOrEqual(PX);
  expect(Math.abs(actual.height - expected.height)).toBeLessThanOrEqual(PX);
};

const center = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

const expectInside = (page: Size, r: Rect) => {
  expect(r.x).toBeGreaterThanOrEqual(-PX);
  expect(r.y).toBeGreaterThanOrEqual(-PX);
  expect(r.x + r.width).toBeLessThanOrEqual(page.width + PX);
  expect(r.y + r.height).toBeLessThanOrEqual(page.height + PX);
};

/** Il rettangolo con la proporzione `ratio` (larghezza / altezza), centrato su `before`, il più grande che ci sta dentro */
const expectFitted = (page: Size, before: Rect, after: Rect, ratio: number) => {
  expect(after.width / after.height, "proporzione").toBeCloseTo(ratio, 2);
  const c0 = center(before);
  const c1 = center(after);
  expect(Math.abs(c1.x - c0.x), "centro x").toBeLessThanOrEqual(1);
  expect(Math.abs(c1.y - c0.y), "centro y").toBeLessThanOrEqual(1);
  expectInside(page, after);
  expect(after.width).toBeLessThanOrEqual(before.width + 1);
  expect(after.height).toBeLessThanOrEqual(before.height + 1);
  // il più grande: tocca il rettangolo di prima almeno su due lati opposti
  const touches = Math.abs(after.width - before.width) <= 1 || Math.abs(after.height - before.height) <= 1;
  expect(touches, `${after.width}×${after.height} dentro ${before.width}×${before.height} non è il più grande`).toBe(true);
};

const A4_PAGE: Size = { width: 2480, height: 3508 };
const A4_LANDSCAPE: Size = { width: 3508, height: 2480 };

it("crop rotazione di 90 gradi", () => {
  // un rettangolo nella zona in alto a sinistra del foglio
  const rect: Rect = { x: 100, y: 200, width: 800, height: 600 };

  // a destra (senso orario): l'alto a sinistra va in alto a destra
  const right = rotate90(A4_PAGE, rect, "right");
  expectSize(right.page, { width: 3508, height: 2480 });
  expectRect(right.rect, { x: 3508 - 200 - 600, y: 100, width: 600, height: 800 });

  // a sinistra (senso antiorario): l'alto a sinistra va in basso a sinistra
  const left = rotate90(A4_PAGE, rect, "left");
  expectSize(left.page, { width: 3508, height: 2480 });
  expectRect(left.rect, { x: 200, y: 2480 - 100 - 800, width: 600, height: 800 });

  // andata e ritorno: si torna al punto di partenza
  const back = rotate90(right.page, right.rect, "left");
  expectSize(back.page, A4_PAGE);
  expectRect(back.rect, rect);

  // quattro volte a destra: il giro completo
  let turn = { page: A4_PAGE, rect };
  for (let i = 0; i < 4; i++) turn = rotate90(turn.page, turn.rect, "right");
  expectSize(turn.page, A4_PAGE);
  expectRect(turn.rect, rect);

  // una pagina non quadrata, un rettangolo in basso a destra
  const page: Size = { width: 1000, height: 600 };
  const corner: Rect = { x: 700, y: 400, width: 300, height: 200 };
  const r = rotate90(page, corner, "right");
  expectSize(r.page, { width: 600, height: 1000 });
  // in basso a destra, ruotato a destra, finisce in basso a sinistra
  expectRect(r.rect, { x: 0, y: 700, width: 200, height: 300 });
});

it("crop proporzione A4", () => {
  // in verticale: più stretto di un A4, si accorcia l'altezza
  const tall: Rect = { x: 100, y: 150, width: 2000, height: 3000 };
  const a = applyRatio(A4_PAGE, tall, "a4");
  expectFitted(A4_PAGE, tall, a, 210 / 297);
  expectRect(a, { x: 100, y: 150 + (3000 - (2000 * 297) / 210) / 2, width: 2000, height: (2000 * 297) / 210 }, 1);

  // in verticale: più largo di un A4, si stringe la larghezza
  const wide: Rect = { x: 300, y: 400, width: 1800, height: 2000 };
  const b = applyRatio(A4_PAGE, wide, "a4");
  expectFitted(A4_PAGE, wide, b, 210 / 297);
  expect(b.height).toBeGreaterThan(b.width);

  // in orizzontale come il rettangolo di partenza: 297:210
  const land: Rect = { x: 50, y: 400, width: 3000, height: 1800 };
  const c = applyRatio(A4_LANDSCAPE, land, "a4");
  expectFitted(A4_LANDSCAPE, land, c, 297 / 210);
  expect(c.width).toBeGreaterThan(c.height);

  // un rettangolo nell'angolo della pagina resta dentro la pagina
  const corner: Rect = { x: 0, y: 0, width: 1200, height: 1000 };
  const d = applyRatio(A4_PAGE, corner, "a4");
  expectFitted(A4_PAGE, corner, d, 297 / 210);
  expectRect(d, { x: 0, y: 500 - (1200 * 210) / 297 / 2, width: 1200, height: (1200 * 210) / 297 }, 1);
});

it("crop proporzioni 10x15 1:1 e libero", () => {
  // 10×15 in verticale: 100:150
  const tall: Rect = { x: 200, y: 300, width: 1500, height: 2600 };
  const a = applyRatio(A4_PAGE, tall, "10x15");
  expectFitted(A4_PAGE, tall, a, 100 / 150);
  expectRect(a, { x: 200, y: 300 + (2600 - 2250) / 2, width: 1500, height: 2250 }, 1);

  // 10×15 in orizzontale: 150:100
  const land: Rect = { x: 100, y: 500, width: 2000, height: 1000 };
  const b = applyRatio(A4_PAGE, land, "10x15");
  expectFitted(A4_PAGE, land, b, 150 / 100);
  expectRect(b, { x: 100 + (2000 - 1500) / 2, y: 500, width: 1500, height: 1000 }, 1);

  // 1:1, da un rettangolo verticale e da uno orizzontale
  const c = applyRatio(A4_PAGE, tall, "1:1");
  expectFitted(A4_PAGE, tall, c, 1);
  expectRect(c, { x: 200, y: 300 + (2600 - 1500) / 2, width: 1500, height: 1500 }, 1);
  const d = applyRatio(A4_PAGE, land, "1:1");
  expectFitted(A4_PAGE, land, d, 1);
  expectRect(d, { x: 100 + (2000 - 1000) / 2, y: 500, width: 1000, height: 1000 }, 1);

  // Libero: il rettangolo resta com'è
  const free: Rect = { x: 123, y: 456, width: 789, height: 1011 };
  expect(applyRatio(A4_PAGE, free, "free")).toEqual(free);
});

/** Gli angoli del rettangolo ruotato di `deg` gradi attorno al suo centro */
const rotatedCorners = (r: Rect, deg: number) => {
  const t = (deg * Math.PI) / 180;
  const c = center(r);
  const a = r.width / 2;
  const b = r.height / 2;
  return [
    [-a, -b],
    [a, -b],
    [a, b],
    [-a, b],
  ].map(([u, v]) => ({ x: c.x + u * Math.cos(t) - v * Math.sin(t), y: c.y + u * Math.sin(t) + v * Math.cos(t) }));
};

/** Quanto va rimpicciolito `r` attorno al centro perché, ruotato di `deg`, stia nella pagina (1 se ci sta già) */
const fitScale = (page: Size, r: Rect, deg: number) => {
  const t = (Math.abs(deg) * Math.PI) / 180;
  const c = center(r);
  const ex = (r.width / 2) * Math.cos(t) + (r.height / 2) * Math.sin(t);
  const ey = (r.width / 2) * Math.sin(t) + (r.height / 2) * Math.cos(t);
  return Math.min(1, c.x / ex, (page.width - c.x) / ex, c.y / ey, (page.height - c.y) / ey);
};

const expectStraightened = (page: Size, before: Rect, result: { angle: number; rect: Rect }, angle: number) => {
  expect(result.angle).toBeCloseTo(angle, 6);
  const r = result.rect;
  // attorno al suo centro e con le stesse proporzioni
  const c0 = center(before);
  const c1 = center(r);
  expect(Math.abs(c1.x - c0.x), "centro x").toBeLessThanOrEqual(1);
  expect(Math.abs(c1.y - c0.y), "centro y").toBeLessThanOrEqual(1);
  expect(r.width / r.height, "proporzione").toBeCloseTo(before.width / before.height, 2);
  // i quattro angoli del rettangolo ruotato dentro la pagina
  for (const p of rotatedCorners(r, angle)) {
    expect(p.x).toBeGreaterThanOrEqual(-PX);
    expect(p.y).toBeGreaterThanOrEqual(-PX);
    expect(p.x).toBeLessThanOrEqual(page.width + PX);
    expect(p.y).toBeLessThanOrEqual(page.height + PX);
  }
  // rimpicciolito quanto basta, non di più
  const s = fitScale(page, before, angle);
  expect(Math.abs(r.width - before.width * s), `larghezza ${r.width} invece di ${before.width * s}`).toBeLessThanOrEqual(1);
  expect(Math.abs(r.height - before.height * s), `altezza ${r.height} invece di ${before.height * s}`).toBeLessThanOrEqual(1);
};

it("crop raddrizza entro 15 gradi", () => {
  const page: Size = { width: 1000, height: 1400 };
  const full: Rect = { x: 0, y: 0, width: 1000, height: 1400 };

  // oltre +15°: si ferma a 15° e il rettangolo della pagina intera si rimpicciolisce
  const over = straighten(page, full, 20);
  expectStraightened(page, full, over, 15);
  expect(over.rect.width).toBeLessThan(1000);

  // oltre -15°: si ferma a -15°, stesso rimpicciolimento
  const under = straighten(page, full, -25);
  expectStraightened(page, full, under, -15);
  expect(Math.abs(under.rect.width - over.rect.width)).toBeLessThanOrEqual(1);

  // esattamente 15°: resta 15°
  expect(straighten(page, full, 15).angle).toBeCloseTo(15, 6);

  // un rettangolo piccolo al centro, che ruotato ci sta: resta com'è
  const small: Rect = { x: 400, y: 600, width: 200, height: 200 };
  const fits = straighten(page, small, 4);
  expect(fits.angle).toBeCloseTo(4, 6);
  expectRect(fits.rect, small);

  // un rettangolo nell'angolo in alto a sinistra: si rimpicciolisce attorno al suo centro, non a quello della pagina
  const corner: Rect = { x: 0, y: 0, width: 600, height: 400 };
  const tilted = straighten(page, corner, -3.5);
  expectStraightened(page, corner, tilted, -3.5);
  expect(tilted.rect.width).toBeLessThan(600);
});

it("crop misure in mm", () => {
  // un A4 a 300 dpi: 2480 × 3508 px
  expect(measureMm({ x: 0, y: 0, width: 2480, height: 3508 }, 300)).toEqual({ width: 210, height: 297, nearA4: true });

  // a 254 dpi un millimetro è 10 px: si arrotonda al millimetro
  expect(measureMm({ x: 10, y: 20, width: 2084, height: 2953 }, 254)).toEqual({ width: 208, height: 295, nearA4: true });
  expect(measureMm({ x: 0, y: 0, width: 2087, height: 2948 }, 254)).toEqual({ width: 209, height: 295, nearA4: true });

  // entro 5 mm da 210 × 297: quasi A4
  expect(measureMm({ x: 0, y: 0, width: 2140, height: 3010 }, 254)).toEqual({ width: 214, height: 301, nearA4: true });
  expect(measureMm({ x: 0, y: 0, width: 2070, height: 2930 }, 254)).toEqual({ width: 207, height: 293, nearA4: true });

  // oltre 5 mm su un lato: non è quasi A4
  expect(measureMm({ x: 0, y: 0, width: 2170, height: 2970 }, 254)).toEqual({ width: 217, height: 297, nearA4: false });
  expect(measureMm({ x: 0, y: 0, width: 2100, height: 2890 }, 254)).toEqual({ width: 210, height: 289, nearA4: false });

  // una foto 10×15 a 600 dpi
  expect(measureMm({ x: 0, y: 0, width: 2362, height: 3543 }, 600)).toEqual({ width: 100, height: 150, nearA4: false });
});
