import { expect, it } from "vitest";
import { findEdges } from "./edges";

// Contratto di edges.ts (lo fissano questi test):
// - `findEdges({ width, height, data })` lavora su RGBA (4 byte per pixel, riga per riga), senza DOM;
// - se trova il foglio restituisce { found: true, corners, angle }:
//   - `corners` sono i quattro angoli { x, y } in pixel dell'immagine ricevuta, nell'ordine
//     alto a sinistra, alto a destra, basso a destra, basso a sinistra;
//   - `angle` è di quanti gradi è ruotato il foglio, positivo in senso orario sullo schermo (y verso il basso);
// - se non trova bordi affidabili restituisce { found: false }, senza angoli.
// Le immagini di prova sono costruite qui pixel per pixel, con il lato lungo di 800 px.

type Pt = { x: number; y: number };
type Img = { width: number; height: number; data: Uint8ClampedArray };
type Rgb = [number, number, number];

/** Numeri pseudo-casuali ripetibili (mulberry32) */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

type Sheet = {
  cx: number;
  cy: number;
  /** larghezza e altezza del foglio in pixel */
  w: number;
  h: number;
  /** gradi, positivo in senso orario sullo schermo */
  deg: number;
  /** colore del foglio nel punto (u, v), coordinate del foglio da 0 a 1 */
  paint: (u: number, v: number) => Rgb;
};

/** Gli angoli veri del foglio: alto a sinistra, alto a destra, basso a destra, basso a sinistra */
const cornersOf = (s: Sheet): Pt[] => {
  const t = (s.deg * Math.PI) / 180;
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => {
    const u = (i * s.w) / 2;
    const v = (j * s.h) / 2;
    return { x: s.cx + u * Math.cos(t) - v * Math.sin(t), y: s.cy + u * Math.sin(t) + v * Math.cos(t) };
  });
};

/** Un foglio ruotato su uno sfondo, con i bordi sfumati di un pixel e un po' di rumore come in una scansione */
const render = (width: number, height: number, background: Rgb, sheet: Sheet, noise: number, seed: number): Img => {
  const data = new Uint8ClampedArray(width * height * 4);
  const rnd = random(seed);
  const t = (sheet.deg * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // il centro del pixel nelle coordinate del foglio
      const dx = x + 0.5 - sheet.cx;
      const dy = y + 0.5 - sheet.cy;
      const u = dx * cos + dy * sin;
      const v = -dx * sin + dy * cos;
      const outside = Math.max(Math.abs(u) - sheet.w / 2, Math.abs(v) - sheet.h / 2);
      const cover = Math.min(1, Math.max(0, 0.5 - outside));
      const ink = cover > 0 ? sheet.paint(u / sheet.w + 0.5, v / sheet.h + 0.5) : background;
      const n = (rnd() - 0.5) * 2 * noise;
      const i = (y * width + x) * 4;
      for (let k = 0; k < 3; k++) data[i + k] = Math.round(background[k] * (1 - cover) + ink[k] * cover + n);
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
};

/** Un foglio scritto: bianco, con qualche riga di testo grigio lontana dai bordi */
const textPage =
  (paper: Rgb) =>
  (u: number, v: number): Rgb => {
    const inText = u > 0.12 && u < 0.85 && v > 0.1 && v < 0.75;
    const line = Math.floor(v * 60) % 3 === 0 && (v * 60) % 1 < 0.6;
    const word = Math.floor(u * 30) % 7 !== 6;
    return inText && line && word ? [90, 90, 95] : paper;
  };

/** Una foto: cielo azzurro in alto, prato e terra in basso, un sole */
const photo = (u: number, v: number): Rgb => {
  if ((u - 0.72) ** 2 + (v - 0.22) ** 2 < 0.006) return [250, 200, 60];
  if (v < 0.45) return [Math.round(60 + 60 * v), Math.round(110 + 80 * v), 200];
  return [Math.round(70 + 60 * u), Math.round(120 - 40 * v), 50];
};

const expectCorners = (found: Pt[] | undefined, truth: Pt[], tol: number) => {
  expect(found, "angoli").toBeDefined();
  expect(found).toHaveLength(4);
  const names = ["alto a sinistra", "alto a destra", "basso a destra", "basso a sinistra"];
  truth.forEach((p, i) => {
    const q = found![i];
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    expect(d, `${names[i]}: (${q.x.toFixed(1)}, ${q.y.toFixed(1)}) invece di (${p.x.toFixed(1)}, ${p.y.toFixed(1)})`).toBeLessThanOrEqual(tol);
  });
};

it("bordi foglio storto", () => {
  // un foglio chiaro di 208 × 295 mm a 2,4 px/mm, ruotato di 2,2° in senso orario, su sfondo scuro: 600 × 800 px
  const sheet: Sheet = { cx: 302, cy: 397, w: 208 * 2.4, h: 295 * 2.4, deg: 2.2, paint: textPage([236, 234, 228]) };
  const img = render(600, 800, [38, 40, 44], sheet, 10, 7);

  const r = findEdges(img);
  expect(r.found).toBe(true);
  if (!r.found) return;
  expectCorners(r.corners, cornersOf(sheet), 6);
  expect(Math.abs(r.angle - 2.2), `angolo ${r.angle}° invece di 2,2°`).toBeLessThanOrEqual(0.3);
});

it("bordi foto 10x15", () => {
  // il vetro di 216 × 297 mm a 2,69 px/mm (582 × 800 px), coperchio chiaro,
  // con una foto 10×15 appoggiata un po' storta (1,5° in senso antiorario) in alto a sinistra
  const k = 800 / 297;
  const sheet: Sheet = { cx: 205, cy: 280, w: 100 * k, h: 150 * k, deg: -1.5, paint: photo };
  const img = render(582, 800, [242, 242, 238], sheet, 8, 11);

  const r = findEdges(img);
  expect(r.found).toBe(true);
  if (!r.found) return;
  expectCorners(r.corners, cornersOf(sheet), 6);
});

it("bordi bianco su bianco non trovati", () => {
  // un A4 bianco scritto sul coperchio bianco: tra foglio e sfondo non c'è contrasto, solo il rumore
  const k = 800 / 297;
  const sheet: Sheet = { cx: 291, cy: 398, w: 205 * k, h: 290 * k, deg: 1.2, paint: textPage([244, 244, 242]) };
  const img = render(582, 800, [243, 243, 241], sheet, 8, 23);

  const r = findEdges(img);
  expect(r.found).toBe(false);
  expect((r as { corners?: unknown }).corners).toBeUndefined();
});
