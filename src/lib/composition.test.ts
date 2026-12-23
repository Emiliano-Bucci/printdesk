import { describe, expect, it } from "vitest";
import {
  addOnePerSheet,
  arrangeNew,
  gestureStep,
  addElements,
  addSheet,
  angleTo,
  bringAllInside,
  bounds,
  bringInside,
  centerOn,
  corners,
  duplicateElement,
  fillArea,
  frame,
  isOutside,
  MAX_SHEETS,
  MIN_SIDE_MM,
  moveElement,
  moveSheet,
  normalizeAngle,
  outside,
  placeNew,
  removeElement,
  removeSheet,
  replaceElement,
  resizeFromCorner,
  resizeTo,
  rotateTo,
  setLandscape,
  setPaper,
  sheetSize,
  startComposition,
  stepBackward,
  stepForward,
  turnQuarter,
  usedSources,
  type Composition,
  type Corner,
  type Placed,
} from "./composition";

// Tutto in millimetri sul foglio, con l'origine in alto a sinistra; gli angoli in gradi, in senso orario.

const A4 = { width: 210, height: 297 };
/** L'area stampabile di un A4 con 3 mm di margine */
const AREA = { x: 3, y: 3, width: 204, height: 291 };

const photo = (patch: Partial<Placed> = {}): Placed => ({
  id: "foto",
  kind: "page",
  source: "s1",
  page: 1,
  cx: 105,
  cy: 110,
  width: 150,
  height: 100,
  angle: 0,
  ...patch,
});

const near = (actual: number, expected: number) => expect(actual).toBeCloseTo(expected, 6);
const nearPoint = (actual: { x: number; y: number }, expected: { x: number; y: number }) => {
  near(actual.x, expected.x);
  near(actual.y, expected.y);
};

const CORNERS: Corner[] = ["nw", "ne", "se", "sw"];
const OPPOSITE: Record<Corner, Corner> = { nw: "se", ne: "sw", se: "nw", sw: "ne" };

describe("composizione: spostare, ridimensionare, ruotare", () => {
  it("la posizione è quella del rettangolo non girato", () => {
    expect(frame(photo())).toEqual({ x: 30, y: 60, width: 150, height: 100 });
    expect(frame(photo({ angle: 12 }))).toEqual({ x: 30, y: 60, width: 150, height: 100 });
  });

  it("spostare cambia solo il centro", () => {
    expect(moveElement(photo({ angle: 12 }), 10, -5)).toEqual(photo({ angle: 12, cx: 115, cy: 105 }));
  });

  it("gli angoli di un elemento girato di 90° in senso orario", () => {
    const c = corners(photo({ angle: 90 }));
    // L'angolo in alto a sinistra finisce in alto a destra
    nearPoint(c.nw, { x: 155, y: 35 });
    nearPoint(c.ne, { x: 155, y: 185 });
    nearPoint(c.se, { x: 55, y: 185 });
    nearPoint(c.sw, { x: 55, y: 35 });
  });

  it("l'ingombro di un elemento girato", () => {
    const b = bounds(photo({ angle: 90 }));
    near(b.x, 55);
    near(b.y, 35);
    near(b.width, 100);
    near(b.height, 150);
    const t = (12 * Math.PI) / 180;
    near(bounds(photo({ angle: 12 })).width, 150 * Math.cos(t) + 100 * Math.sin(t));
  });

  it.each(CORNERS)("dall'angolo %s, a ogni rotazione, quello opposto resta fermo e le proporzioni restano", (corner) => {
    for (const angle of [0, 12, 90, -135, 180]) {
      const before = photo({ angle });
      const at = corners(before)[corner];
      const still = corners(before)[OPPOSITE[corner]];
      // Sulla diagonale, a 1,2 volte la misura
      const to = { x: still.x + (at.x - still.x) * 1.2, y: still.y + (at.y - still.y) * 1.2 };
      const after = resizeFromCorner(before, corner, to, true);
      near(after.width, 180);
      near(after.height, 120);
      expect(after.angle).toBe(angle);
      nearPoint(corners(after)[OPPOSITE[corner]], still);
      nearPoint(corners(after)[corner], to);
    }
  });

  it("fuori dalla diagonale le proporzioni restano lo stesso", () => {
    const after = resizeFromCorner(photo(), "se", { x: 200, y: 160 }, true);
    near(after.width / after.height, 1.5);
    nearPoint(corners(after).nw, { x: 30, y: 60 });
  });

  it("con le proporzioni libere l'angolo segue il mouse", () => {
    const before = photo({ angle: 30 });
    const still = corners(before).nw;
    const to = { x: 170, y: 200 };
    const after = resizeFromCorner(before, "se", to, false);
    nearPoint(corners(after).se, to);
    nearPoint(corners(after).nw, still);
  });

  it("non si rovescia né sparisce: sotto la misura minima si ferma", () => {
    const locked = resizeFromCorner(photo(), "se", { x: 0, y: 0 }, true);
    near(locked.height, MIN_SIDE_MM);
    near(locked.width, MIN_SIDE_MM * 1.5);
    nearPoint(corners(locked).nw, { x: 30, y: 60 });
    const free = resizeFromCorner(photo(), "se", { x: 0, y: 0 }, false);
    near(free.width, MIN_SIDE_MM);
    near(free.height, MIN_SIDE_MM);
  });

  it("la misura scritta a mano tiene fermi «da sinistra» e «dall'alto»", () => {
    expect(resizeTo(photo(), { width: 120 }, true)).toEqual(photo({ width: 120, height: 80, cx: 90, cy: 100 }));
    expect(resizeTo(photo(), { height: 50 }, true)).toEqual(photo({ width: 75, height: 50, cx: 67.5, cy: 85 }));
    expect(resizeTo(photo(), { width: 120 }, false)).toEqual(photo({ width: 120, cx: 90 }));
    // Un numero che non è una misura non cambia niente
    for (const width of [0, -3, NaN, Infinity]) expect(resizeTo(photo(), { width }, true)).toEqual(photo());
  });

  it("una misura scritta sotto il minimo si ferma lì", () => {
    const locked = resizeTo(photo(), { width: 0.001 }, true);
    near(locked.height, MIN_SIDE_MM);
    near(locked.width, MIN_SIDE_MM * 1.5);
    near(resizeTo(photo(), { width: 6 }, true).height, MIN_SIDE_MM);
    expect(resizeTo(photo(), { height: 1 }, false)).toMatchObject({ width: 150, height: MIN_SIDE_MM });
  });

  it("una striscia già più sottile del minimo non salta al primo tocco", () => {
    const strip = photo({ width: 200, height: 3 });
    const at = corners(strip).se;
    expect(resizeFromCorner(strip, "se", at, true)).toBe(strip);
    expect(resizeFromCorner(strip, "se", at, false)).toBe(strip);
    near(resizeFromCorner(strip, "se", { x: at.x + 20, y: at.y }, false).height, 3);
    near(resizeFromCorner(strip, "se", { x: 0, y: 0 }, true).height, 3);
  });

  it("chi non cambia niente resta lo stesso oggetto, anche con gli arrotondamenti", () => {
    const e = photo({ angle: 12.3, width: 150.1, height: 70.7, cx: 101.3, cy: 99.7 });
    expect(moveElement(e, 0, 0)).toBe(e);
    expect(rotateTo(e, 12.3)).toBe(e);
    expect(rotateTo(e, 372.3)).toBe(e);
    expect(resizeTo(e, { width: 150.1 }, true)).toBe(e);
    expect(resizeFromCorner(e, "nw", corners(e).nw, true)).toBe(e);
    const centered = centerOn(e, A4);
    expect(centerOn(centered, A4)).toBe(centered);
    const full = fillArea(e, AREA);
    expect(fillArea(full, AREA)).toBe(full);
    expect(bringInside(full, AREA)).toBe(full);
  });

  it("un numero che non è valido non cambia niente", () => {
    const e = photo();
    expect(moveElement(e, NaN, 5)).toBe(e);
    expect(resizeFromCorner(e, "se", { x: Infinity, y: 10 }, true)).toBe(e);
    expect(resizeFromCorner(e, "se", { x: NaN, y: 10 }, false)).toBe(e);
  });

  it("ruotare tiene fermo il centro, con l'angolo fra -180 (escluso) e 180", () => {
    expect(rotateTo(photo(), 12)).toEqual(photo({ angle: 12 }));
    expect(turnQuarter(photo({ angle: 100 }), 1)).toEqual(photo({ angle: -170 }));
    expect(turnQuarter(photo(), -1)).toEqual(photo({ angle: -90 }));
    expect([0, 180, -180, 181, 360, -360, 725].map(normalizeAngle)).toEqual([0, 180, 180, -179, 0, 0, 5]);
    expect(rotateTo(photo({ angle: 7 }), NaN)).toEqual(photo({ angle: 7 }));
  });

  it("l'angolo verso il mouse: la maniglia sta sopra l'elemento", () => {
    near(angleTo(photo(), { x: 105, y: 0 }), 0);
    near(angleTo(photo(), { x: 200, y: 110 }), 90);
    near(angleTo(photo(), { x: 105, y: 250 }), 180);
    near(angleTo(photo(), { x: 0, y: 110 }), -90);
  });

  it("il foglio in orizzontale scambia i lati", () => {
    const paper = { media: "iso_a4_210x297mm", ...A4 };
    expect(sheetSize({ paper, landscape: false })).toEqual(A4);
    expect(sheetSize({ paper, landscape: true })).toEqual({ width: 297, height: 210 });
  });
});

describe("composizione: ordine e copie", () => {
  const a = photo({ id: "a" });
  const b = photo({ id: "b" });
  const c = photo({ id: "c" });
  const other = { id: "f2", elements: [photo({ id: "d" })] };
  const comp: Composition = {
    paper: { media: "iso_a4_210x297mm", ...A4 },
    landscape: false,
    sheets: [{ id: "f1", elements: [a, b, c] }, other],
  };
  const ids = (x: Composition) => x.sheets.map((s) => s.elements.map((e) => e.id).join(""));

  it("avanti e dietro di un posto; in cima e in fondo non cambia niente", () => {
    expect(ids(stepForward(comp, "a"))).toEqual(["bac", "d"]);
    expect(ids(stepBackward(comp, "c"))).toEqual(["acb", "d"]);
    expect(stepForward(comp, "c")).toBe(comp);
    expect(stepBackward(comp, "a")).toBe(comp);
    expect(stepForward(comp, "manca")).toBe(comp);
  });

  it("la copia sta subito sopra, spostata di 5 mm, e il resto non cambia", () => {
    const next = duplicateElement(comp, "b", "b2");
    expect(ids(next)).toEqual(["abb2c", "d"]);
    expect(next.sheets[0].elements[2]).toEqual({ ...b, id: "b2", cx: b.cx + 5, cy: b.cy + 5 });
    expect(next.sheets[0].elements[1]).toBe(b);
    expect(next.sheets[1]).toBe(other);
    expect(ids(comp)).toEqual(["abc", "d"]);
  });

  it("eliminare e cambiare toccano solo l'elemento scelto", () => {
    expect(ids(removeElement(comp, "b"))).toEqual(["ac", "d"]);
    expect(removeElement(comp, "manca")).toBe(comp);
    const next = replaceElement(comp, "b", (e) => moveElement(e, 1, 0));
    expect(next.sheets[0].elements[1].cx).toBe(b.cx + 1);
    expect(next.sheets[0].elements[0]).toBe(a);
    expect(next.sheets[1]).toBe(other);
    // Chi non cambia l'elemento non cambia la composizione: niente passi vuoti da annullare
    expect(replaceElement(comp, "b", (e) => e)).toBe(comp);
  });
});

describe("composizione: fuori area", () => {
  it("quanti millimetri escono, lato per lato", () => {
    expect(outside(photo(), AREA)).toEqual({ left: 0, top: 0, right: 0, bottom: 0 });
    // Come la tavola: a 69 mm da sinistra esce di 12 mm a destra
    expect(outside(photo({ cx: 144 }), AREA)).toEqual({ left: 0, top: 0, right: 12, bottom: 0 });
    expect(outside(photo({ cx: 70, cy: 40 }), AREA)).toEqual({ left: 8, top: 13, right: 0, bottom: 0 });
  });

  it("un elemento girato conta con il suo ingombro", () => {
    // 45°: l'ingombro è 250/√2 mm per lato
    const half = 250 / Math.SQRT2 / 2;
    const o = outside(photo({ cx: 80, angle: 45 }), AREA);
    near(o.left, 3 - (80 - half));
    expect(o.right).toBe(0);
  });

  it("un errore di calcolo non è uscire", () => {
    expect(isOutside(photo({ cx: 132 + 1e-9 }), AREA)).toBe(false);
    expect(isOutside(photo({ cx: 132.2 }), AREA)).toBe(true);
  });

  it("riporta dentro spostando il meno possibile", () => {
    expect(bringInside(photo({ cx: 144 }), AREA)).toEqual(photo({ cx: 132 }));
    const inside = photo();
    expect(bringInside(inside, AREA)).toBe(inside);
    const turned = bringInside(photo({ cx: 0, cy: 300, angle: 45 }), AREA);
    expect(turned).toMatchObject({ width: 150, height: 100, angle: 45 });
    expect(isOutside(turned, AREA)).toBe(false);
  });

  it("rimpicciolisce solo quello che è troppo grande, con le stesse proporzioni", () => {
    const big = bringInside(photo({ width: 300, height: 200, angle: 12 }), AREA);
    near(big.width / big.height, 1.5);
    near(bounds(big).width, AREA.width);
    expect(isOutside(big, AREA)).toBe(false);
  });

  it("centra sul foglio e riempi l'area stampabile", () => {
    expect(centerOn(photo({ cx: 10, cy: 10 }), A4)).toEqual(photo({ cx: 105, cy: 148.5 }));
    const full = fillArea(photo({ width: 30, height: 20, cx: 10 }), AREA);
    near(full.width, 204);
    near(full.height, 136);
    near(full.cx, 105);
    near(full.cy, 148.5);
    const turned = fillArea(photo({ width: 30, height: 20, angle: 90 }), AREA);
    near(bounds(turned).height, 291);
    expect(isOutside(turned, AREA)).toBe(false);
  });
});

describe("composizione: fogli e formato", () => {
  const paper = { media: "iso_a4_210x297mm", ...A4 };
  const start = startComposition(paper, "a");
  const three = addSheet(addSheet(start, "b", "a"), "c", "b");
  const ids = (c: Composition) => c.sheets.map((s) => s.id).join("");

  it("un foglio nuovo va dopo quello scelto, fino al massimo", () => {
    expect(ids(three)).toBe("abc");
    expect(ids(addSheet(three, "d", "a"))).toBe("adbc");
    let full = start;
    for (let i = 1; i < MAX_SHEETS; i++) full = addSheet(full, `f${i}`, "a");
    expect(full.sheets).toHaveLength(MAX_SHEETS);
    expect(addSheet(full, "troppi", "a")).toBe(full);
  });

  it("un foglio si toglie, l'ultimo rimasto no", () => {
    expect(ids(removeSheet(three, "b"))).toBe("ac");
    expect(removeSheet(three, "x")).toBe(three);
    expect(removeSheet(start, "a")).toBe(start);
  });

  it("un foglio si sposta con i suoi elementi, senza uscire dall'elenco", () => {
    const full = addElements(three, "a", [photo()]);
    const moved = moveSheet(full, "a", 2);
    expect(ids(moved)).toBe("bca");
    expect(moved.sheets[2]).toBe(full.sheets[0]);
    expect(ids(moveSheet(three, "c", -4))).toBe("cab");
    expect(moveSheet(three, "a", 0)).toBe(three);
    expect(moveSheet(three, "x", 1)).toBe(three);
  });

  it("cambiare carta o verso tiene gli elementi dove sono", () => {
    const c = addElements(start, "a", [photo()]);
    const a5 = setPaper(c, { media: "iso_a5_148x210mm", width: 148, height: 210 });
    expect(a5.sheets).toBe(c.sheets);
    expect(setPaper(c, { ...paper })).toBe(c);
    const wide = setLandscape(c, true);
    expect(wide.sheets).toBe(c.sheets);
    expect(sheetSize(wide)).toEqual({ width: 297, height: 210 });
    expect(setLandscape(c, false)).toBe(c);
  });

  it("gli elementi nuovi vanno in cima; su un foglio che non c'è non cambia niente", () => {
    const c = addElements(addElements(start, "a", [photo()]), "a", [photo({ id: "due", source: "s2" })]);
    expect(c.sheets[0].elements.map((e) => e.id)).toEqual(["foto", "due"]);
    expect([...usedSources(c)]).toEqual(["s1", "s2"]);
    expect(addElements(c, "x", [photo()])).toBe(c);
    expect(addElements(c, "a", [])).toBe(c);
  });

  it("un elemento nuovo sta in mezzo all'area, alla misura vera o il più grande che ci sta", () => {
    const from = { id: "e", source: "s1", page: 2 };
    expect(placeNew(from, { width: 90, height: 60 }, AREA)).toEqual({ ...from, kind: "page", cx: 105, cy: 148.5, width: 90, height: 60, angle: 0 });
    const big = placeNew(from, { width: 420, height: 297 }, AREA);
    near(big.width, 204);
    near(big.height, (204 * 297) / 420);
    expect(isOutside(big, AREA)).toBe(false);
  });

  it("un elemento nuovo già girato sta nell'area con il suo ingombro", () => {
    const [side] = arrangeNew([{ id: "e", source: "s1", page: 1, width: 210, height: 297, angle: 270 }], AREA);
    expect(side.angle).toBe(-90);
    near(side.width / side.height, 210 / 297);
    near(bounds(side).width, 204);
    expect(isOutside(side, AREA)).toBe(false);
  });

  it("riporta dentro tutti gli elementi che escono, e lascia gli altri fogli", () => {
    const c = addElements(addElements(three, "a", [photo({ cx: 190 }), photo({ id: "ok" })]), "b", [photo()]);
    const inside = bringAllInside(c, () => AREA);
    expect(inside.sheets[0].elements.some((e) => isOutside(e, AREA))).toBe(false);
    expect(inside.sheets[0].elements[1]).toBe(c.sheets[0].elements[1]);
    expect(inside.sheets[1]).toBe(c.sheets[1]);
    expect(bringAllInside(inside, () => AREA)).toBe(inside);
  });

  it("ogni foglio ha la sua area: un retro capovolto arriva dove il fronte non arriva", () => {
    const low = photo({ cy: 240 });
    const c = addElements(addElements(three, "a", [low]), "b", [{ ...low, id: "b1" }]);
    const front = { x: 3, y: 3, width: 204, height: 270 };
    const back = { ...front, y: 24 };
    const inside = bringAllInside(c, (i) => (i === 1 ? back : front));
    expect(isOutside(inside.sheets[0].elements[0], front)).toBe(false);
    expect(inside.sheets[0]).not.toBe(c.sheets[0]);
    expect(inside.sheets[1]).toBe(c.sheets[1]);
  });
});

it("composizione: un gesto cambia solo il suo elemento, e tornando indietro torna la composizione di partenza", () => {
  const paper = { media: "iso_a4_210x297mm", width: 210, height: 297 };
  const a = placeNew({ id: "a", source: "s", page: 1 }, { width: 40, height: 30 }, { x: 0, y: 0, width: 210, height: 297 });
  const before = addElements(startComposition(paper, "f1"), "f1", [a]);
  const moved = gestureStep(before, before, "a", moveElement(a, 10, 0));
  expect(moved.sheets[0].elements[0].cx).toBe(a.cx + 10);
  expect(gestureStep(moved, before, "a", a)).toBe(before);
  // A metà gesto arrivano un altro elemento e un'altra carta: restano
  const small = { media: "piccola", width: 100, height: 150 };
  const now = setPaper(addElements(moved, "f1", [{ ...a, id: "b" }]), small);
  const next = gestureStep(now, before, "a", moveElement(a, 20, 0));
  expect(next.sheets[0].elements.map((e) => [e.id, e.cx])).toEqual([["a", a.cx + 20], ["b", a.cx]]);
  expect(next.paper).toBe(small);
});

const inside = (e: { cx: number; cy: number; width: number; height: number }, r: { x: number; y: number; width: number; height: number }) =>
  e.cx - e.width / 2 >= r.x - 0.01 && e.cy - e.height / 2 >= r.y - 0.01 && e.cx + e.width / 2 <= r.x + r.width + 0.01 && e.cy + e.height / 2 <= r.y + r.height + 0.01;
const overlap = (a: { cx: number; cy: number; width: number; height: number }, b: typeof a) =>
  Math.abs(a.cx - b.cx) < (a.width + b.width) / 2 - 0.01 && Math.abs(a.cy - b.cy) < (a.height + b.height) / 2 - 0.01;

it("composizione: più pagine insieme stanno nell'area senza coprirsi, con le loro proporzioni", () => {
  const area = { x: 3, y: 3, width: 204, height: 291 };
  for (let n = 1; n <= 30; n++) {
    const items = Array.from({ length: n }, (_, i) => ({ id: `${i}`, source: "s", page: i + 1, ...(i % 3 ? { width: 210, height: 297 } : { width: 150, height: 100 }) }));
    const placed = arrangeNew(items, area);
    expect(placed.map((e) => e.id)).toEqual(items.map((e) => e.id));
    placed.forEach((e, i) => {
      expect(inside(e, area)).toBe(true);
      expect(e.width / e.height).toBeCloseTo(items[i].width / items[i].height, 6);
      placed.slice(0, i).forEach((o) => expect(overlap(e, o)).toBe(false));
    });
  }
  // Se ci stanno, alla loro misura
  const small = arrangeNew([1, 2].map((page) => ({ id: `${page}`, source: "s", page, width: 80, height: 60 })), area);
  expect(small.map((e) => [e.width, e.height])).toEqual([[80, 60], [80, 60]]);
});

it("composizione: un elemento nuovo va accanto a quelli che ci sono, o sopra se accanto sarebbe troppo piccolo", () => {
  const area = { x: 3, y: 3, width: 204, height: 291 };
  const photo = placeNew({ id: "p", source: "s", page: 1 }, { width: 200, height: 90 }, { x: 3, y: 3, width: 204, height: 90 });
  const [page] = arrangeNew([{ id: "a", source: "s", page: 1, width: 210, height: 297 }], area, [photo]);
  expect(overlap(page, photo)).toBe(false);
  expect(inside(page, area)).toBe(true);
  const middle = placeNew({ id: "m", source: "s", page: 1 }, { width: 180, height: 250 }, area);
  const [over] = arrangeNew([{ id: "b", source: "s", page: 1, width: 210, height: 297 }], area, [middle]);
  expect([over.cx, over.cy]).toEqual([105, 148.5]);
});

it("composizione: alla misura vera un elemento va accanto solo se ci sta intero", () => {
  const area = { x: 3, y: 3, width: 204, height: 291 };
  const scan = [{ id: "s", source: "s", page: 1, width: 119, height: 166 }];
  const under = (height: number) => placeNew({ id: "p", source: "s", page: 1 }, { width: 200, height }, { x: 3, y: 3, width: 204, height });
  for (const [height, beside] of [[100, true], [140, false]] as const) {
    const photo = under(height);
    const [e] = arrangeNew(scan, area, [photo], true);
    expect([e.width, e.height]).toEqual([119, 166]);
    expect(overlap(e, photo)).toBe(!beside);
    expect(inside(e, area)).toBe(true);
  }
  // Una che non ci sta comunque si rimpicciolisce come le altre
  const big = [{ ...scan[0], width: 210, height: 297 }];
  expect(arrangeNew(big, area, [under(100)], true)).toEqual(arrangeNew(big, area, [under(100)]));
});

it("composizione: una pagina per foglio, dal foglio vuoto o da quello dopo, fino al massimo dei fogli", () => {
  const paper = { media: "iso_a4_210x297mm", width: 210, height: 297 };
  const area = { x: 3, y: 3, width: 204, height: 291 };
  const items = [1, 2, 3].map((page) => ({ id: `e${page}`, source: "s", page, width: 100, height: 100 }));
  let k = 0;
  const id = () => `n${++k}`;
  const start = startComposition(paper, "f1");
  const first = addOnePerSheet(start, "f1", items, () => area, id)!;
  expect(first.sheets.map((s) => [s.id, s.elements.map((e) => e.id)])).toEqual([["f1", ["e1"]], ["n1", ["e2"]], ["n2", ["e3"]]]);
  const second = addOnePerSheet(first, "f1", items.slice(0, 1), () => area, id)!;
  expect(second.sheets.map((s) => s.id)).toEqual(["f1", "n3", "n1", "n2"]);
  expect(addOnePerSheet(start, "f1", Array.from({ length: 101 }, (_, i) => ({ ...items[0], id: `${i}` })), () => area, id)).toBeNull();
  // Ognuna nell'area del suo foglio: un retro capovolto ha la sua
  const back = { ...area, y: 12 };
  const page = [1, 2, 3, 4].map((p) => ({ id: `p${p}`, source: "s", page: p, width: 210, height: 297 }));
  const ys = (c: typeof start) => c.sheets.map((s) => s.elements.map((e) => e.cy));
  const byIndex = (i: number) => (i % 2 ? back : area);
  expect(ys(addOnePerSheet(start, "f1", page, byIndex, id)!)).toEqual([[148.5], [157.5], [148.5], [157.5]]);
  expect(ys(addOnePerSheet(first, "f1", page.slice(0, 2), byIndex, id)!).slice(1, 3)).toEqual([[157.5], [148.5]]);
});
