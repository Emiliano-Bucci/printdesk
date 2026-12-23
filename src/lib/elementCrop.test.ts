import { describe, expect, it } from "vitest";
import { duplicateElement, fillArea, moveElement, resizeTo, rotateTo, startComposition, turned, addElements, type Placed } from "./composition";
import { cropToRatio, cropToSize, dragHandle, handleAt, ratioValue, sameCrop, slidePage, uncropped, WHOLE, type Handle } from "./elementCrop";

const photo = (patch: Partial<Placed> = {}): Placed => ({
  id: "foto", kind: "page", source: "s1", page: 1, cx: 105, cy: 110, width: 150, height: 100, angle: 0, ...patch,
});
const HANDLES: Handle[] = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];

/** Dove sta sul foglio il punto (u, v) della pagina, in frazioni: calcolato dalla parte visibile, senza passare da uncropped */
function onSheet(e: Placed, u: number, v: number) {
  const c = e.crop ?? WHOLE;
  const p = turned(((u - c.x) / c.width - 0.5) * e.width, ((v - c.y) / c.height - 0.5) * e.height, e.angle);
  return { x: e.cx + p.x, y: e.cy + p.y };
}
function expectStill(before: Placed, after: Placed) {
  for (const [u, v] of [[0, 0], [1, 0], [0.4, 0.6], [1, 1]]) {
    const [a, b] = [onSheet(before, u, v), onSheet(after, u, v)];
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.01);
  }
}
/** La maniglia tirata verso l'interno di (dx, dy) millimetri lungo i lati dell'elemento */
function pull(e: Placed, h: Handle, dx: number, dy: number, ratio: number | null = null) {
  const at = handleAt(e, h);
  const v = turned(-h[0] * dx, -h[1] * dy, e.angle);
  return dragHandle(e, h, { x: at.x + v.x, y: at.y + v.y }, ratio);
}
function expectInPage(e: Placed) {
  const c = e.crop ?? WHOLE;
  for (const low of [c.x, c.y]) expect(low).toBeGreaterThanOrEqual(0);
  for (const high of [c.x + c.width, c.y + c.height]) expect(high).toBeLessThanOrEqual(1 + 1e-9);
}

it("ritaglio: quello che resta non si muove", () => {
  for (const angle of [0, 90, 12]) {
    for (const h of HANDLES) {
      const e = photo({ angle });
      const once = pull(e, h, 30, 20);
      expect(once.width).toBeCloseTo(h[0] ? 120 : 150, 6);
      expect(once.height).toBeCloseTo(h[1] ? 80 : 100, 6);
      expectStill(e, once);
      // Un secondo taglio, dalla parte opposta
      const twice = pull(once, [-h[0], -h[1]] as unknown as Handle, 10, 10);
      expectStill(e, twice);
      expectInPage(twice);
    }
  }
});

it("ritaglio: togliere e riprendere", () => {
  const e = photo({ angle: 12 });
  const cut = pull(pull(e, [1, 1], 30, 20), [-1, 0], 25, 0);
  const back = uncropped(cut);
  expect(back).not.toHaveProperty("crop");
  for (const k of ["cx", "cy", "width", "height", "angle"] as const) expect(back[k]).toBeCloseTo(e[k], 6);
  // Allargando fino ai bordi il ritaglio non c'è più
  const wide = pull(pull(cut, [1, 1], -500, -500), [-1, -1], -500, -500);
  expect(wide).not.toHaveProperty("crop");
  expect(wide.width).toBeCloseTo(150, 6);
  // Spostato, girato e ridimensionato: la pagina intera segue
  const moved = resizeTo(rotateTo(moveElement(cut, 12, -7), 40), { width: cut.width * 2 }, true);
  const whole = uncropped(moved);
  expect([whole.width, whole.height, whole.angle]).toEqual([expect.closeTo(300, 6), expect.closeTo(200, 6), 40]);
  expectStill(moved, whole);
  expect(uncropped(fillArea(cut, { x: 3, y: 3, width: 204, height: 291 })).width / 150).toBeGreaterThan(1);
  expect(uncropped(e)).toBe(e);
});

describe("ritaglio: limiti", () => {
  it("non esce dalla pagina e non scende sotto 5 mm", () => {
    for (const angle of [0, 90, 12]) {
      for (const h of HANDLES) {
        for (const ratio of [null, 1, 1.5]) {
          const small = pull(photo({ angle }), h, 1000, 1000, ratio);
          expect(Math.min(small.width, small.height)).toBeGreaterThanOrEqual(5 - 1e-9);
          expectInPage(small);
          const large = pull(small, h, -1000, -1000, ratio);
          expect(large.width).toBeLessThanOrEqual(150 + 1e-6);
          expect(large.height).toBeLessThanOrEqual(100 + 1e-6);
          expectInPage(large);
          expectStill(photo({ angle }), large);
        }
      }
    }
  });
  it("tagliare e riprendere non è una modifica, un millimetro sì", () => {
    const e = photo({ angle: 12 });
    expect(sameCrop(e, uncropped(cropToRatio(e, "1:1")))).toBe(true);
    expect(sameCrop(e, cropToSize(e, { width: e.width - 1 }, null))).toBe(false);
    const cut = cropToSize(e, { width: e.width / 2 }, null);
    expect(sameCrop(cut, slidePage(cut, -1, 0))).toBe(false);
  });
  it("l'arrotondamento non lo porta fuori: l'archivio lo rifiuterebbe", () => {
    const e = photo({ width: 176.23846522357243, height: 103.17362858595962, angle: 12 });
    expectInPage(cropToSize(e, { width: 301 }, 1.5));
    // Tante operazioni di fila, sempre le stesse
    let seed = 7;
    const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 400; i++) {
      let now = photo({ width: 20 + next() * 180, height: 20 + next() * 180, angle: next() * 360 - 180 });
      for (let k = 0; k < 12; k++) {
        const ratio = [null, 1, 1.5, next() + 0.5][k % 4];
        const h = HANDLES[Math.floor(next() * 8)];
        now = [
          () => pull(now, h, next() * 200 - 100, next() * 200 - 100, ratio),
          () => cropToSize(now, { width: next() * 300 }, ratio),
          () => cropToRatio(now, "10x15"),
          () => slidePage(now, next() * 200 - 100, next() * 200 - 100),
        ][Math.floor(next() * 4)]();
        expectInPage(now);
      }
    }
  });
  it("un elemento già più piccolo resta com'è", () => {
    const strip = photo({ height: 3 });
    expect(pull(strip, [0, 1], 0, 2)).toBe(strip);
    expect(pull(strip, [1, 0], 50, 0).height).toBeCloseTo(3, 9);
  });
  it("chi non cambia niente, o un numero non valido, lascia lo stesso oggetto", () => {
    const cut = pull(photo(), [1, 1], 30, 20);
    expect(pull(cut, [1, 1], 0, 0)).toBe(cut);
    expect(dragHandle(cut, [1, 1], { x: NaN, y: 0 })).toBe(cut);
    expect(slidePage(cut, NaN, 0)).toBe(cut);
    expect(slidePage(photo(), 10, 10)).toEqual(photo());
    for (const width of [NaN, 0, -4, cut.width]) expect(cropToSize(cut, { width })).toBe(cut);
  });
  it("la pagina scorre dietro la cornice, che non si muove, finché la riempie", () => {
    const cut = pull(photo({ angle: 90 }), [1, 1], 50, 40);
    // Girata di 90°, a destra sul foglio è verso l'alto della pagina: la cornice va verso il basso
    const slid = slidePage(cut, 10, 0);
    expect(slid.crop!.y - cut.crop!.y).toBeCloseTo(0.1, 9);
    expect({ ...slid, crop: 0 }).toEqual({ ...cut, crop: 0 });
    const far = slidePage(cut, 1000, -1000);
    expectInPage(far);
    expect(far.crop!.x + far.crop!.width).toBeCloseTo(1, 9);
  });
  it("una misura scritta parte dallo stesso angolo, e si sposta solo se non ci sta", () => {
    const e = photo();
    const a = cropToSize(e, { width: 110 });
    expect([a.width, a.height, a.crop!.x]).toEqual([expect.closeTo(110, 9), 100, 0]);
    expectStill(e, a);
    const right = pull(e, [-1, 0], 100, 0);
    const b = cropToSize(right, { width: 90 });
    expect([b.width, b.crop!.x + b.crop!.width]).toEqual([expect.closeTo(90, 9), expect.closeTo(1, 9)]);
    expect(cropToSize(right, { width: 900 }).width).toBeCloseTo(150, 9);
    expect(cropToSize(e, { height: 1 }).height).toBeCloseTo(5, 9);
    expect(cropToSize(e, { width: 60 }, 1.5).height).toBeCloseTo(40, 9);
  });
});

it("ritaglio: proporzioni e copie", () => {
  const e = photo({ width: 160, angle: 12 });
  expect(ratioValue(e, "free")).toBeNull();
  for (const [ratio, value] of [["original", 1.6], ["10x15", 1.5], ["1:1", 1]] as const) {
    const cut = cropToRatio(e, ratio);
    expect(cut.width / cut.height).toBeCloseTo(value, 9);
    expectStill(e, cut);
    for (const h of HANDLES) {
      const dragged = pull(cut, h, 23, 31, ratioValue(cut, ratio));
      expect(dragged.width / dragged.height).toBeCloseTo(value, 6);
      expect(dragged.width).toBeLessThan(cut.width);
      expectStill(e, dragged);
    }
  }
  // Una cornice in verticale prende le proporzioni in verticale
  const tall = cropToRatio(pull(e, [1, 0], 100, 0), "10x15");
  expect(tall.width / tall.height).toBeCloseTo(2 / 3, 9);
  const c = addElements(startComposition({ media: "a4", width: 210, height: 297 }, "f1"), "f1", [tall]);
  expect(duplicateElement(c, "foto", "copia").sheets[0].elements[1].crop).toEqual(tall.crop);
});
