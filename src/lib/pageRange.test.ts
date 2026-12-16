import { describe, expect, it } from "vitest";
import {
  allPages,
  chosenPages,
  extendList,
  formatRange,
  listFromRange,
  movePage,
  parseRange,
  rangeOf,
  togglePage,
  type PageList,
} from "./pageRange";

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

describe("formatRange", () => {
  it("tutte nel loro ordine: vuoto", () => {
    expect(formatRange([1, 2, 3], 3)).toBe("");
  });

  it("le pagine di fila diventano un intervallo", () => {
    expect(formatRange([1, 2], 3)).toBe("1-2");
    expect(formatRange([1, 2, 3, 5], 5)).toBe("1-3, 5");
    expect(formatRange([2, 1, 3], 3)).toBe("2, 1, 3");
  });

  it("si rilegge uguale", () => {
    for (const p of [[3], [1, 3], [4, 5, 1, 2], [2, 1]]) {
      expect(parseRange(formatRange(p, 5), 5)).toEqual({ ok: true, pages: p });
    }
  });
});

describe("campo Pagine e caselle della colonna", () => {
  const view = (l: PageList) => ({ order: [...l.order], off: [...l.off].sort(), text: rangeOf(l) });

  it("togliere la pagina 3 scrive 1-2", () => {
    expect(view(togglePage(allPages(3), 3))).toEqual({ order: [1, 2, 3], off: [3], text: "1-2" });
  });

  it("scrivere 1, 3 toglie la 2, che resta al suo posto nella colonna", () => {
    const l = listFromRange(allPages(3), [1, 3]);
    expect(view(l)).toEqual({ order: [1, 2, 3], off: [2], text: "1, 3" });
    expect(chosenPages(l)).toEqual([1, 3]);
  });

  it("1-3, 5 su 5 pagine toglie solo la 4", () => {
    const r = parseRange("1-3, 5", 5);
    if (!r.ok) throw new Error(r.error);
    expect(view(listFromRange(allPages(5), r.pages))).toEqual({ order: [1, 2, 3, 4, 5], off: [4], text: "1-3, 5" });
  });

  it("con le pagine in un altro ordine, la tolta va dopo quella che la precede di numero", () => {
    expect(view(listFromRange(allPages(4), [3, 1]))).toEqual({ order: [3, 4, 1, 2], off: [2, 4], text: "3, 1" });
  });

  it("l'ultima pagina rimasta non si toglie", () => {
    const one = togglePage(togglePage(allPages(3), 1), 2);
    expect(chosenPages(one)).toEqual([3]);
    expect(togglePage(one, 3)).toBe(one);
  });

  it("riordinare scrive l'ordine nuovo, e rimesse in ordine tornano Tutte", () => {
    const moved = movePage(allPages(3), 2, 0);
    expect(view(moved)).toEqual({ order: [2, 1, 3], off: [], text: "2, 1, 3" });
    expect(rangeOf(movePage(moved, 2, 1))).toBe("");
  });

  it("le pagine tolte restano tolte quando si sposta", () => {
    const l = movePage(togglePage(allPages(3), 3), 2, 0);
    expect(view(l)).toEqual({ order: [2, 1, 3], off: [3], text: "2, 1" });
    expect(chosenPages(l)).toEqual([2, 1]);
  });

  it("un posto fuori dalla colonna si ferma al bordo", () => {
    expect(movePage(allPages(3), 1, 9).order).toEqual([2, 3, 1]);
    expect(movePage(allPages(3), 3, -1).order).toEqual([3, 1, 2]);
  });

  it("un file aggiunto mette le sue pagine in fondo, da stampare", () => {
    expect(view(extendList(togglePage(allPages(2), 2), 4))).toEqual({ order: [1, 2, 3, 4], off: [2], text: "1, 3-4" });
  });
});
