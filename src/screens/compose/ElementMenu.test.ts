// Dove stanno i tre puntini di un elemento: accanto, e mai dove non si vedono.
import { describe, expect, it } from "vitest";
import { menuPlace } from "../../components/ActionMenu";
import type { Placed } from "../../lib/composition";
import { dotsPlace } from "./ElementMenu";

const A4 = { width: 210, height: 297 };
/** Un elemento dal suo angolo in alto a sinistra, in millimetri; un pixel per millimetro */
const at = (x: number, y: number, width: number, height: number, angle = 0) =>
  dotsPlace({ id: "a", kind: "page", source: "s", page: 1, cx: x + width / 2, cy: y + height / 2, width, height, angle } as Placed, A4, 1);

describe("i tre puntini di un elemento", () => {
  it("a destra dell'angolo in alto; sul bordo destro a sinistra", () => {
    expect(at(20, 50, 100, 80)).toEqual({ left: 134, top: 43 });
    expect(at(110, 50, 100, 80)).toEqual({ left: 66, top: 43 });
  });
  it("largo come il foglio: appena fuori, sotto la maniglia dell'angolo", () => {
    expect(at(0, 50, 210, 80)).toEqual({ left: 212, top: 64 });
    expect(at(0, 50, 210, 20)).toEqual({ left: 212, top: 84 });
  });
  it("girato vale l'ingombro", () => {
    expect(at(50, 50, 100, 40, 90)).toEqual({ left: 134, top: 13 });
  });
  it("tutto fuori dal foglio, restano dove si vedono", () => {
    for (const p of [at(-300, -200, 100, 80), at(400, 500, 100, 80), at(-200, 100, 700, 700)]) {
      expect(p.left).toBeGreaterThanOrEqual(-32);
      expect(p.left).toBeLessThanOrEqual(212);
      expect(p.top).toBeGreaterThanOrEqual(0);
      expect(p.top).toBeLessThanOrEqual(267);
    }
  });
});

describe("il menu", () => {
  const view = { width: 960, height: 640 };
  const button = (left: number, top: number) => ({ left, right: left + 30, top, bottom: top + 30 });
  it("sotto a sinistra; dove non ci sta a destra e sopra", () => {
    expect(menuPlace(button(100, 100), 290, view)).toEqual({ left: 100, top: 136, above: false });
    expect(menuPlace(button(900, 500), 290, view)).toEqual({ left: 694, top: 204, above: true });
  });
  it("sempre dentro la finestra", () => {
    expect(menuPlace(button(-60, 300), 600, view)).toEqual({ left: 8, top: 8, above: true });
  });
});
