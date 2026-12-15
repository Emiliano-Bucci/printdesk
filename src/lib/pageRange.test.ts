import { describe, expect, it } from "vitest";
import { parseRange } from "./pageRange";

const pages = (text: string, total = 10) => {
  const r = parseRange(text, total);
  return r.ok ? r.pages : r.error;
};

describe("parseRange", () => {
  it("vuoto: tutte le pagine", () => {
    expect(pages("", 3)).toEqual([1, 2, 3]);
    expect(pages("   ", 2)).toEqual([1, 2]);
  });

  it("pagine e intervalli, nell'ordine scritto", () => {
    expect(pages("1-3, 5")).toEqual([1, 2, 3, 5]);
    expect(pages("5, 1-3")).toEqual([5, 1, 2, 3]);
    expect(pages("5-3")).toEqual([5, 4, 3]);
    expect(pages("2 4;6")).toEqual([2, 4, 6]);
    expect(pages("1 – 3")).toEqual([1, 2, 3]);
  });

  it("intervalli aperti: fino all'ultima o dalla prima", () => {
    expect(pages("8-")).toEqual([8, 9, 10]);
    expect(pages("-2")).toEqual([1, 2]);
  });

  it("una pagina ripetuta conta una volta, la prima", () => {
    expect(pages("3, 1-4")).toEqual([3, 1, 2, 4]);
  });

  it("pagine che non ci sono", () => {
    expect(pages("0")).toBe("Il file ha 10 pagine: la pagina 0 non c'è.");
    expect(pages("2-12")).toBe("Il file ha 10 pagine: la pagina 12 non c'è.");
    expect(pages("2", 1)).toBe("Il file ha 1 pagina: la pagina 2 non c'è.");
  });

  it("testo che non è un intervallo", () => {
    expect(pages("1-3, a")).toBe('Non capisco "a": scrivi le pagine così, 1-3, 5.');
    expect(pages("1--3")).toBe('Non capisco "1--3": scrivi le pagine così, 1-3, 5.');
    expect(pages("1.5")).toBe('Non capisco "1.5": scrivi le pagine così, 1-3, 5.');
    expect(pages("99999")).toBe('Non capisco "99999": scrivi le pagine così, 1-3, 5.');
    expect(pages("-")).toBe('Non capisco "-": scrivi le pagine così, 1-3, 5.');
    expect(pages(",,")).toBe("Scrivi almeno una pagina, per esempio 1-3, 5.");
    expect(pages("1,".repeat(200))).toBe("Il testo delle pagine è troppo lungo.");
    expect(pages("1-3-5")).toBe('Non capisco "1-3-5": scrivi le pagine così, 1-3, 5.');
  });

  it("trattini, zeri e spazi che si scrivono davvero", () => {
    // Il segno meno (U+2212) di chi copia da un documento
    expect(pages("2\u22124")).toEqual([2, 3, 4]);
    expect(pages("05, 007")).toEqual([5, 7]);
    // Un intervallo lasciato a metà arriva all'ultima
    expect(pages("3 - , 5")).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("mai più pagine di quelle del file", () => {
    const r = parseRange("1-100, 100-1, 1-100", 100);
    expect(r.ok && r.pages.length).toBe(100);
  });

  it("un file senza pagine non ha niente da stampare", () => {
    expect(pages("", 0)).toBe("Il file non ha pagine da stampare.");
    expect(pages("1", 0)).toBe("Il file non ha pagine da stampare.");
  });
});
