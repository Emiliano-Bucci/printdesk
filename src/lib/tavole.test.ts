// Le tavole della contro-proposta (T2 del piano docs/plans/contro-proposta.md):
// cambiano solo nei dati, e la struttura resta quella fotografata in
// src/lib/__fixtures__/tavole-struttura.json prima del task. Le tavole di
// Scrivania e Stampante sono rifotografate dopo il cambio stampante (T27 di
// docs/plans/cambio-stampante.md), che le ha ridisegnate. Il confronto dei
// dati con il catalogo sta in src/lib/__fixtures__/dati-tavole.ts.
import { describe, expect, it } from "vitest";
import { BOARDS, problemiDatiTavole } from "./__fixtures__/dati-tavole";
import fixture from "./__fixtures__/tavole-struttura.json";
import { impronta, strutturaTavola } from "./__fixtures__/struttura";

describe("tavole della contro-proposta", () => {
  it("tavole cambiate solo nei dati", () => {
    const expected = fixture as Record<string, { elementi: number; impronta: string }>;
    const boards = Object.keys(BOARDS).sort();
    expect(boards.length).toBeGreaterThan(0);
    expect(boards, "le tavole sono quelle del fixture").toEqual(Object.keys(expected).sort());
    const changed = boards.flatMap((board) => {
      const s = strutturaTavola(BOARDS[board]);
      const got = { elementi: s.split("\n").length, impronta: impronta(s) };
      const want = expected[board];
      return want && (got.elementi !== want.elementi || got.impronta !== want.impronta)
        ? [`cp/${board}: struttura cambiata (${want.elementi} → ${got.elementi} righe)`]
        : [];
    });
    expect(changed).toEqual([]);
  });

  it("catalogo: dati delle tavole uguali agli scenari", () => {
    const { controllati, problemi } = problemiDatiTavole();
    expect(controllati).toBeGreaterThan(0);
    expect(problemi).toEqual([]);
  });
});
