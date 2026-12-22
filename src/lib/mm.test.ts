import { expect, it } from "vitest";
import { formatTenths, parseNumber } from "./mm";

it("millimetri: un decimale con la virgola, senza zeri inutili", () => {
  expect([150, 61.54, 0.04, -0.04, -3.25, 1234.5].map(formatTenths)).toEqual(["150", "61,5", "0", "0", "-3,2", "1234,5"]);
});

it("millimetri: si leggono la virgola, il punto e l'unità; il resto non è un numero", () => {
  expect(["12,5", "12.5", " 30 ", "40 mm", "12°", "-5", ",5"].map(parseNumber)).toEqual([12.5, 12.5, 30, 40, 12, -5, 0.5]);
  expect(["", "abc", "1,2,3", "1e3", "-", "Infinity"].map(parseNumber)).toEqual([null, null, null, null, null, null]);
});
