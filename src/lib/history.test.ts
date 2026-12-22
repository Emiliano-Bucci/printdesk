import { expect, it } from "vitest";
import { moveElement, replaceElement, type Composition, type Placed } from "./composition";
import { adjustAll, canRedo, canUndo, change, closeGesture, MAX_STEPS, redo, startHistory, undo, type History } from "./history";

const run = (...values: string[]) => values.reduce((h, v) => change(h, v), startHistory("0"));

it("storia: un gesto, un passo", () => {
  // Un trascinamento: tante posizioni, un solo passo da annullare
  let h = run("a");
  for (const v of ["b1", "b2", "b3"]) h = change(h, v, "sposta-1");
  expect(h.present).toBe("b3");
  h = undo(h);
  expect(h.present).toBe("a");
  h = redo(h);
  expect(h.present).toBe("b3");
  expect(undo(undo(h)).present).toBe("0");
});

it("storia: due gesti di fila sono due passi", () => {
  let h = change(startHistory("0"), "a", "sposta-1");
  h = change(h, "b", "sposta-2");
  expect(undo(h).present).toBe("a");
  // Lo stesso nome dopo la fine del gesto, o dopo un cambio in mezzo, è un gesto nuovo
  h = change(closeGesture(change(startHistory("0"), "a", "frecce")), "b", "frecce");
  expect(undo(h).present).toBe("a");
  h = change(change(change(startHistory("0"), "a", "frecce"), "b"), "c", "frecce");
  expect(undo(h).present).toBe("b");
});

it("storia: dopo un annulla il gesto di prima non si riprende", () => {
  let h = change(change(startHistory("0"), "a", "x"), "b", "y");
  h = undo(h);
  h = change(h, "c", "x");
  expect(undo(h).present).toBe("a");
});

it("storia: un cambio nuovo svuota Ripeti", () => {
  let h = undo(run("a", "b"));
  expect(canRedo(h)).toBe(true);
  h = change(h, "c");
  expect(canRedo(h)).toBe(false);
  expect(redo(h)).toBe(h);
  expect(undo(h).present).toBe("a");
});

it("storia: chi non cambia niente non lascia passi né svuota Ripeti", () => {
  const h = undo(run("a", "b"));
  expect(change(h, h.present)).toBe(h);
  const start = startHistory("0");
  expect([canUndo(start), canRedo(start)]).toEqual([false, false]);
  expect(undo(start)).toBe(start);
});

it("storia: un gesto che torna al punto di partenza non lascia passi", () => {
  const h = change(change(run("a"), "b", "sposta"), "a", "sposta");
  expect(undo(closeGesture(h)).present).toBe("0");
});

it("storia: un trascinamento vero che torna al punto di partenza non lascia passi", () => {
  const element: Placed = { id: "a", kind: "page", source: "s", page: 1, cx: 50, cy: 50, width: 40, height: 30, angle: 0 };
  const start: Composition = {
    paper: { media: "iso_a4_210x297mm", width: 210, height: 297 },
    landscape: false,
    sheets: [{ id: "f1", elements: [element] }],
  };
  let h = startHistory(start);
  for (const dx of [3, 8, 0]) h = change(h, replaceElement(start, "a", (e) => moveElement(e, dx, 0)), "sposta");
  expect(h.present).toBe(start);
  expect(canUndo(h)).toBe(false);
});

it(`storia: al massimo ${MAX_STEPS} passi`, () => {
  let h: History<number> = startHistory(0);
  for (let i = 1; i <= MAX_STEPS + 20; i++) h = change(h, i);
  let steps = 0;
  while (canUndo(h)) {
    h = undo(h);
    steps++;
  }
  expect(steps).toBe(MAX_STEPS);
  expect(h.present).toBe(20);
});

it("storia: un cambio che vale da sempre resta dopo Annulla e Ripeti, e non è un passo", () => {
  const h = undo(change(change(startHistory("0"), "a"), "b"));
  const all = adjustAll(h, (s) => `${s}!`);
  expect(all.present).toBe("a!");
  expect(undo(all).present).toBe("0!");
  expect(redo(all).present).toBe("b!");
  expect(all.past).toHaveLength(h.past.length);
});
