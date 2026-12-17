import { describe, expect, it } from "vitest";
import type { Edges, Point } from "./edges";
import { readImageDpi } from "./imageSize";
import { withJpegDpi } from "./pages";
import { dragRect, fitted, fromEdges, tenths, turnedSize, wholePage } from "./useCrop";

const DPI = 300;
const px = (mm: number) => (mm / 25.4) * DPI;

/** Gli angoli di un foglio w × h (pixel) centrato in (cx, cy), ruotato di `deg` gradi in senso orario */
function sheet(cx: number, cy: number, w: number, h: number, deg: number): Edges {
  const a = (deg * Math.PI) / 180;
  const at = (x: number, y: number): Point => ({ x: cx + x * Math.cos(a) - y * Math.sin(a), y: cy + x * Math.sin(a) + y * Math.cos(a) });
  return { found: true, corners: [at(-w / 2, -h / 2), at(w / 2, -h / 2), at(w / 2, h / 2), at(-w / 2, h / 2)], angle: deg };
}

describe("ritaglio dai bordi trovati", () => {
  const source = { width: Math.round(px(230)), height: Math.round(px(315)) };

  it("un foglio quasi A4 storto: rettangolo sul foglio, raddrizzato al contrario, proporzione A4", () => {
    const g = fromEdges(sheet(source.width / 2, source.height / 2, px(208), px(295), -2.2), source, 0, DPI);
    expect(g.angle).toBe(2.2);
    expect(g.ratio).toBe("a4");
    const rect = fitted(turnedSize(source, 0), g);
    expect(rect.width / rect.height).toBeCloseTo(210 / 297, 3);
    expect(Math.abs(rect.width - px(208))).toBeLessThan(px(1));
    expect(rect.x + rect.width / 2).toBeCloseTo(source.width / 2, 3);
  });

  it("un foglio che non è A4 resta libero", () => {
    const g = fromEdges(sheet(source.width / 2, source.height / 2, px(150), px(100), 1.04), source, 0, DPI);
    expect(g.ratio).toBe("free");
    expect(g.angle).toBe(-1);
    expect(g.base.width).toBeCloseTo(px(150), 3);
    expect(g.base.height).toBeCloseTo(px(100), 3);
  });

  it("con la pagina girata di un quarto il rettangolo si gira con lei", () => {
    const g = fromEdges(sheet(px(60), px(80), px(100), px(150), 0), source, 1, DPI);
    const page = turnedSize(source, 1);
    expect(page).toEqual({ width: source.height, height: source.width });
    // A destra il punto (x, y) va in (H - y, x)
    expect(g.base.x + g.base.width / 2).toBeCloseTo(source.height - px(80), 3);
    expect(g.base.y + g.base.height / 2).toBeCloseTo(px(60), 3);
    expect(g.base.width).toBeCloseTo(px(150), 3);
    expect(g.base.height).toBeCloseTo(px(100), 3);
  });

  it("senza bordi: la pagina intera, dritta", () => {
    expect(fromEdges({ found: false }, source, 0, DPI)).toEqual(wholePage(source, 0));
    expect(wholePage(source, 3).base).toEqual({ x: 0, y: 0, width: source.height, height: source.width });
  });

  it("i gradi a decimi, senza lo zero negativo", () => {
    expect(tenths(2.24)).toBe(2.2);
    expect(Object.is(tenths(-0.04), 0)).toBe(true);
  });
});

describe("trascinare le maniglie", () => {
  const page = { width: 1000, height: 1400 };
  const start = { x: 100, y: 100, width: 800, height: 1200 };

  it("un angolo libero muove i suoi due lati, l'opposto resta fermo", () => {
    expect(dragRect(page, start, -1, -1, 50, 80, null)).toEqual({ x: 150, y: 180, width: 750, height: 1120 });
    expect(dragRect(page, start, 1, 1, 500, 500, null)).toEqual({ x: 100, y: 100, width: 900, height: 1300 });
  });

  it("con le proporzioni fisse l'angolo le tiene, e il rettangolo resta nella pagina", () => {
    const r = dragRect(page, start, 1, 1, -200, -10, 800 / 1200);
    expect(r.width / r.height).toBeCloseTo(800 / 1200, 6);
    expect(r.x).toBe(100);
    expect(r.y).toBe(100);
    const big = dragRect(page, start, -1, -1, -500, -500, 800 / 1200);
    expect(big.x).toBeGreaterThanOrEqual(0);
    expect(big.y).toBeGreaterThanOrEqual(0);
    expect(big.x + big.width).toBeCloseTo(900, 6);
    expect(big.width / big.height).toBeCloseTo(800 / 1200, 6);
  });

  it("un lato con le proporzioni fisse allarga l'altro asse attorno al centro", () => {
    const r = dragRect(page, { x: 300, y: 300, width: 200, height: 400 }, 1, 0, 100, 0, 0.5);
    expect(r).toEqual({ x: 300, y: 200, width: 300, height: 600 });
  });

  it("al centro sposta il rettangolo, senza uscire", () => {
    expect(dragRect(page, start, 0, 0, 500, -500, null)).toEqual({ ...start, x: 200, y: 0 });
  });

  it("un lato non scende sotto la misura minima", () => {
    const r = dragRect(page, start, 1, 0, -2000, 0, null);
    expect(r.width).toBeGreaterThan(0);
    expect(r.x).toBe(100);
  });
});

describe("la densità del JPEG ritagliato", () => {
  // SOI, APP0 JFIF senza unità, EOI: abbastanza per l'intestazione
  const jfif = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9]);

  it("scrive i dpi nell'intestazione JFIF", async () => {
    const out = await withJpegDpi(new Blob([jfif], { type: "image/jpeg" }), 300);
    expect(out.size).toBe(jfif.length);
    expect(await readImageDpi(out)).toBe(300);
  });

  it("aggiunge l'intestazione JFIF se manca", async () => {
    const bare = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const out = await withJpegDpi(new Blob([bare], { type: "image/jpeg" }), 212.4);
    expect(out.size).toBe(bare.length + 18);
    expect(await readImageDpi(out)).toBe(212);
  });
});
