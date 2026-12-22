import { describe, expect, it } from "vitest";
import { corners, frame, type Placed } from "./composition";
import { snapAngle, snapCorner, snapMove, snapTargets, SNAP_PX, type Targets } from "./guides";

const SHEET = { width: 210, height: 297 };
const AREA = { x: 3, y: 4, width: 203, height: 288 };
/** 6 pixel a 2 pixel per millimetro */
const TOL = SNAP_PX / 2;

/** Un elemento dal suo angolo in alto a sinistra, prima della rotazione */
const at = (id: string, x: number, y: number, width: number, height: number, angle = 0): Placed => ({
  id,
  kind: "page",
  source: "s1",
  page: 1,
  cx: x + width / 2,
  cy: y + height / 2,
  width,
  height,
  angle,
});

const targets = (others: Placed[] = []): Targets => snapTargets(SHEET, AREA, others);
const near = (actual: number, expected: number) => expect(actual).toBeCloseTo(expected, 6);

describe("guide: aggancio", () => {
  it.each([
    ["bordo sinistro del foglio", at("e", 0.8, 100, 50, 30), 0],
    ["bordo sinistro dell'area", at("e", 2.5, 100, 50, 30), 3],
    ["bordo destro dell'area", at("e", 154.5, 100, 50, 30), 156],
    ["bordo destro del foglio", at("e", 159.5, 100, 50, 30), 160],
    ["centro del foglio", at("e", 78, 100, 50, 30), 80],
  ])("%s", (_, element, x) => {
    const r = snapMove(element, targets(), TOL);
    near(frame(r.element).x, x);
    // In altezza non c'è niente di vicino: non si muove e non c'è la guida
    near(frame(r.element).y, 100);
    expect(r.guides.every((g) => g.axis === "x")).toBe(true);
  });

  it("i bordi in alto e in basso, e il centro", () => {
    near(frame(snapMove(at("e", 60, 5, 50, 30), targets(), TOL).element).y, 4);
    near(frame(snapMove(at("e", 60, 260, 50, 30), targets(), TOL).element).y, 262);
    near(frame(snapMove(at("e", 60, 132, 50, 30), targets(), TOL).element).y, 133.5);
  });

  it("oltre la distanza non si aggancia", () => {
    const element = at("e", 40, 100, 50, 30);
    const r = snapMove(element, targets(), TOL);
    expect(r.element).toBe(element);
    expect(r.guides).toEqual([]);
    expect(snapMove(at("e", 3 + TOL + 0.01, 100, 50, 30), targets(), TOL).guides).toEqual([]);
    near(frame(snapMove(at("e", 3 + TOL - 0.01, 100, 50, 30), targets(), TOL).element).x, 3);
  });

  it("bordi e centro degli altri elementi, con la distanza", () => {
    // Come la tavola: due foto allineate a 15 mm, una sotto l'altra a 12 mm
    const above = at("mare", 15, 20, 120, 80);
    const r = snapMove(at("monti", 16.5, 112, 90, 60), targets([above]), TOL);
    near(frame(r.element).x, 15);
    expect(r.guides).toEqual([{ axis: "x", at: 15, gap: { from: 100, to: 112, across: 60 } }]);
    // Il centro sul centro
    near(snapMove(at("e", 45, 150, 58, 30), targets([above]), TOL).element.cx, 75);
    // Un bordo sull'altro bordo: a contatto
    near(frame(snapMove(at("e", 136, 150, 40, 30), targets([above]), TOL).element).x, 135);
  });

  it.each(["AB", "BA"])("in una colonna la distanza è dal vicino, con ogni ordine (%s)", (order) => {
    const column = { A: at("A", 15, 20, 60, 40), B: at("B", 15, 80, 60, 40) };
    const others = [...order].map((k) => column[k as "A" | "B"]);
    const r = snapMove(at("C", 16, 140, 60, 40), targets(others), TOL);
    expect(r.guides).toEqual([{ axis: "x", at: 15, gap: { from: 120, to: 140, across: 45 } }]);
  });

  it("vince la guida più vicina", () => {
    // L'area è a 3 mm, l'altro elemento a 5: da 4,3 vince il secondo, da 3,6 la prima
    const other = at("o", 5, 200, 77, 30);
    near(frame(snapMove(at("e", 4.3, 100, 50, 30), targets([other]), TOL).element).x, 5);
    near(frame(snapMove(at("e", 3.6, 100, 50, 30), targets([other]), TOL).element).x, 3);
  });

  it("un elemento girato si aggancia con il suo ingombro", () => {
    // 50 × 30 girato di 90°: l'ingombro è 30 × 50
    const r = snapMove({ ...at("e", 0, 0, 50, 30, 90), cx: 19, cy: 120 }, targets(), TOL);
    near(r.element.cx, 18);
  });

  it("ridimensionando si aggancia l'angolo trascinato, e quello opposto resta fermo", () => {
    const e = at("e", 30, 60, 60, 40);
    // Le proporzioni bloccate: l'angolo a 104 mm va al centro, 105
    const locked = snapCorner(e, "se", { x: 104, y: 60 + (74 * 40) / 60 }, true, targets(), TOL);
    near(corners(locked.element).se.x, 105);
    near(locked.element.width / locked.element.height, 1.5);
    near(frame(locked.element).x, 30);
    near(frame(locked.element).y, 60);
    expect(locked.guides.map((g) => [g.axis, g.at])).toEqual([["x", 105]]);
    // Libere: ogni lato con la sua guida
    const free = snapCorner(e, "se", { x: 104, y: 147 }, false, targets(), TOL);
    near(corners(free.element).se.x, 105);
    near(corners(free.element).se.y, 148.5);
    expect(free.guides).toHaveLength(2);
  });

  it("con le proporzioni bloccate vince la linea che sposta meno l'angolo", () => {
    // La y a 148,5 dista 2 mm, ma in un 3:1 ci si arriva spostando la x di 6; la x a 105 dista 2,5
    const wide = at("e", 12.5, 116.5, 90, 30);
    const r = snapCorner(wide, "se", { x: 102.5, y: 146.5 }, true, targets(), TOL);
    near(corners(r.element).se.x, 105);
    expect(r.guides.map((g) => [g.axis, g.at])).toEqual([["x", 105]]);
  });

  it("con le proporzioni bloccate l'angolo non salta mai oltre la distanza di aggancio", () => {
    // 5:1: la y a 148,5 dista 2 mm, ma porterebbe la x avanti di 10
    const strip = at("e", 20, 126.5, 100, 20);
    const r = snapCorner(strip, "se", { x: 120, y: 146.5 }, true, targets(), TOL);
    near(corners(r.element).se.x, 120);
    expect(r.guides).toEqual([]);
  });

  it("un elemento affiancato non toglie la distanza da quello sopra", () => {
    const above = at("A", 15, 20, 60, 40);
    const beside = at("B", 75, 85, 60, 40);
    const r = snapMove(at("C", 16, 80, 60, 40), targets([beside, above]), TOL);
    // La linea a 75 è di tutti e tre: il bordo destro di A e di C, il sinistro di B
    expect(r.guides).toEqual([{ axis: "x", at: 75, gap: { from: 60, to: 80, across: 45 } }]);
  });

  it("non si aggancia alle linee dalla parte dell'angolo fermo", () => {
    const small = at("e", 3, 40, 20, 20);
    const r = snapCorner(small, "se", { x: 8.5, y: 60 }, false, targets(), 6);
    near(r.element.width, 5.5);
    expect(r.guides).toEqual([]);
  });

  it.each([0, 90, 180, -90])("da ogni angolo, girato di %s°, arriva sulla linea e l'opposto resta fermo", (angle) => {
    const opposite = { nw: "se", ne: "sw", se: "nw", sw: "ne" } as const;
    // Grande e in mezzo: ogni angolo ha vicino un bordo dell'area
    const e = { ...at("e", 0, 0, 100, 150, angle), cx: 104.5, cy: 148 };
    for (const corner of ["nw", "ne", "se", "sw"] as const) {
      for (const locked of [true, false]) {
        const from = corners(e)[corner];
        const still = corners(e)[opposite[corner]];
        const line = from.x < e.cx ? 3 : 206;
        const k = (line + 1 - still.x) / (from.x - still.x);
        const to = { x: line + 1, y: locked ? still.y + (from.y - still.y) * k : from.y };
        const r = snapCorner(e, corner, to, locked, snapTargets(SHEET, AREA, []), 2);
        near(corners(r.element)[corner].x, line);
        near(corners(r.element)[opposite[corner]].x, still.x);
        near(corners(r.element)[opposite[corner]].y, still.y);
        if (locked) near(r.element.width / r.element.height, 100 / 150);
      }
    }
  });

  it("un elemento girato di 90° si ridimensiona agganciandosi; di traverso no", () => {
    const e = at("e", 30, 60, 60, 40, 90);
    const still = corners(e).nw;
    const se = corners(e).se;
    const free = snapCorner(e, "se", { x: 4, y: se.y }, false, targets(), TOL);
    near(corners(free.element).se.x, 3);
    near(corners(free.element).nw.x, still.x);
    const tilted = at("e", 30, 60, 60, 40, 12);
    expect(snapCorner(tilted, "se", { x: 104, y: 140 }, false, targets(), TOL).guides).toEqual([]);
    near(corners(snapCorner(tilted, "se", { x: 104, y: 140 }, false, targets(), TOL).element).se.x, 104);
  });
});

describe("guide: scatti", () => {
  it("con Cmd non si aggancia", () => {
    const element = at("e", 2.5, 100, 50, 30);
    const r = snapMove(element, targets(), 0);
    expect(r).toEqual({ element, guides: [] });
    expect(snapCorner(element, "se", { x: 104, y: 147 }, false, targets(), 0).guides).toEqual([]);
    expect(snapAngle(91, { free: true })).toBe(91);
  });

  it("la rotazione scatta agli angoli retti entro 2°", () => {
    expect([1.9, -2, 88.1, 92, 178.5, -179, -91].map((a) => snapAngle(a))).toEqual([0, 0, 90, 90, 180, 180, -90]);
    expect([2.1, 87.9, 12, -45].map((a) => snapAngle(a))).toEqual([2.1, 87.9, 12, -45]);
  });

  it("con Maiuscole va di 15° in 15°", () => {
    expect([12, 7, -50, 172, 173, -173].map((a) => snapAngle(a, { steps: true }))).toEqual([15, 0, -45, 165, 180, 180]);
  });
});
