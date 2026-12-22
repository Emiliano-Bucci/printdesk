import { describe, expect, it, vi } from "vitest";
import {
  actualScale,
  borrowCopy,
  fileProblem,
  joinDocuments,
  MAX_FILE_BYTES,
  MAX_FILES,
  MAX_PAGES,
  openDocuments,
  openImage,
  pagePixels,
  pagesProblem,
  placement,
  shouldRotate,
  shownTurns,
  type Fit,
  type PageDocument,
  withCrops,
} from "./pages";

describe("pagePixels", () => {
  it("A4 a 300 dpi", () => {
    expect(pagePixels(21000, 29700)).toEqual({ width: 2480, height: 3508 });
  });

  it("Letter a 300 dpi", () => {
    expect(pagePixels(21590, 27940)).toEqual({ width: 2550, height: 3300 });
  });

  it("10x15 cm a 300 dpi", () => {
    expect(pagePixels(10000, 15000)).toEqual({ width: 1181, height: 1772 });
  });

  it("segue i dpi", () => {
    expect(pagePixels(21000, 29700, 150)).toEqual({ width: 1240, height: 1754 });
  });
});

describe("placement", () => {
  const rect = (src: [number, number], dst: [number, number], look = {}) => {
    const p = placement(src[0], src[1], dst[0], dst[1], look);
    return { rotation: p.rotation, ...p.rect };
  };

  it("intera e centrata: bande ai lati o sopra e sotto", () => {
    expect(rect([100, 200], [200, 200])).toEqual({ rotation: 0, x: 50, y: 0, width: 100, height: 200 });
    expect(rect([50, 100], [200, 400])).toEqual({ rotation: 0, x: 0, y: 0, width: 200, height: 400 });
  });

  it("orizzontale su un foglio verticale: si gira da sola", () => {
    expect(rect([200, 100], [100, 200])).toEqual({ rotation: 90, x: 0, y: 0, width: 100, height: 200 });
  });

  it("capovolta: mezzo giro in più", () => {
    expect(rect([100, 200], [100, 200], { upsideDown: true }).rotation).toBe(180);
    expect(rect([200, 100], [100, 200], { upsideDown: true }).rotation).toBe(270);
  });

  it("riempiendo il foglio taglia quello che avanza, sempre centrata", () => {
    expect(rect([100, 100], [100, 200], { fit: "fill" })).toEqual({ rotation: 0, x: -50, y: 0, width: 200, height: 200 });
  });
});

describe("Adatta, Reale e Riempi", () => {
  // Una pagina PDF A4 verticale, in punti (595 × 842), e i fogli a 300 dpi
  const A4_PT: [number, number] = [595.28, 841.89];
  const SHEETS = {
    A4: { hmm: [21000, 29700] },
    "10×15": { hmm: [10000, 15000] },
    Legal: { hmm: [21590, 35560] },
  } as const;
  const on = (sheet: keyof typeof SHEETS, fit: Fit, src: [number, number] = A4_PT) => {
    const [wHmm, hHmm] = SHEETS[sheet].hmm;
    const { width, height } = pagePixels(wHmm, hHmm);
    const p = placement(src[0], src[1], width, height, { fit }, actualScale(width, wHmm, 72));
    // Al pixel: "+ 0" e "- 0" sono lo stesso bordo
    const r = (n: number) => Math.round(n) + 0;
    return { sheet: [width, height], rotation: p.rotation, rect: [r(p.rect.x), r(p.rect.y), r(p.rect.width), r(p.rect.height)] };
  };

  it("su A4 una pagina A4 è uguale nei tre modi: riempie il foglio (al pixel)", () => {
    for (const fit of ["fit", "actual", "fill"] as const) {
      const [x, y, w, h] = on("A4", fit).rect;
      expect([x, y, w], fit).toEqual([0, 0, 2480]);
      expect(Math.abs(h - 3508), fit).toBeLessThanOrEqual(1);
    }
  });

  it("su 10×15 Adatta lascia bianco sopra e sotto, Reale ne mostra il centro, Riempi taglia i lati", () => {
    expect(on("10×15", "fit").rect).toEqual([0, 51, 1181, 1670]);
    // La pagina resta grande quanto un A4: sul foglio ne entra solo il centro
    expect(on("10×15", "actual").rect).toEqual([-650, -868, 2480, 3508]);
    expect(on("10×15", "fill").rect).toEqual([-36, 0, 1253, 1772]);
  });

  it("su Legal Adatta la allarga fino ai lati, Reale la lascia A4 al centro, Riempi taglia i lati", () => {
    expect(on("Legal", "fit").rect).toEqual([0, 297, 2550, 3606]);
    expect(on("Legal", "actual").rect).toEqual([35, 346, 2480, 3508]);
    expect(on("Legal", "fill").rect).toEqual([-210, 0, 2970, 4200]);
  });

  it("una pagina orizzontale si gira da sola anche alla misura vera", () => {
    const turned = on("A4", "actual", [A4_PT[1], A4_PT[0]]);
    expect(turned.rotation).toBe(90);
    expect(turned.rect.slice(0, 3)).toEqual([0, 0, 2480]);
  });
});

describe("rotazione scelta", () => {
  it("parte da quella automatica: un quarto a sinistra rimette dritta una foto girata da sola", () => {
    expect(placement(200, 100, 100, 200, { turns: -1 }).rotation).toBe(0);
    expect(placement(200, 100, 100, 200, { turns: 1 }).rotation).toBe(180);
  });

  it("una pagina dritta girata di un quarto entra nel foglio girata, intera", () => {
    const p = placement(100, 200, 100, 200, { turns: 1 });
    expect(p.rotation).toBe(90);
    expect(p.rect).toEqual({ x: 0, y: 75, width: 100, height: 50 });
  });

  it("capovolta per il retro, sopra la rotazione scelta", () => {
    expect(placement(100, 200, 100, 200, { turns: 3, upsideDown: true }).rotation).toBe(90);
  });
});

describe("shownTurns: come escono le pagine girate", () => {
  const A4 = { widthHmm: 21000, heightHmm: 29700 };
  const LANDSCAPE = { widthHmm: 29700, heightHmm: 21000 };
  const measure = async (n: number) => (n === 2 ? LANDSCAPE : A4);

  it("non toccate o rimesse com'erano: niente", async () => {
    expect(await shownTurns({ measure }, {}, A4)).toEqual({});
    expect(await shownTurns({ measure }, { 1: 0, 2: 0, 3: 4 }, A4)).toEqual({});
  });

  it("la rotazione automatica più quella scelta; dritta in tutto non c'è", async () => {
    expect(await shownTurns({ measure }, { 1: 1, 2: 3 }, A4)).toEqual({ 1: 1 });
    expect(await shownTurns({ measure }, { 2: 1 }, A4)).toEqual({ 2: 2 });
    expect(await shownTurns({ measure }, { 2: -1, 3: -1 }, A4)).toEqual({ 3: 3 });
  });

  it("segue il foglio; senza foglio resta quella scelta", async () => {
    expect(await shownTurns({ measure }, { 1: 1, 2: 3 }, LANDSCAPE)).toEqual({ 1: 2, 2: 3 });
    expect(await shownTurns({ measure }, { 1: 1, 2: 3 }, null)).toEqual({ 1: 1, 2: 3 });
  });
});

describe("joinDocuments", () => {
  const doc = (name: string, pages: number, released: string[]): PageDocument => ({
    pages,
    render: async (n) => new Blob([`${name}${n}`]),
    measure: async (n) => ({ widthHmm: n * 100, heightHmm: pages }),
    release: () => released.push(name),
  });

  it("le pagine del secondo file seguono quelle del primo, e si chiudono insieme", async () => {
    const released: string[] = [];
    const joined = joinDocuments([doc("a", 2, released), doc("b", 3, released)]);
    expect(joined.pages).toBe(5);
    const sheet = { widthHmm: 21000, heightHmm: 29700 };
    expect(await (await joined.render(2, sheet)).text()).toBe("a2");
    expect(await (await joined.render(3, sheet)).text()).toBe("b1");
    expect(await (await joined.render(5, sheet)).text()).toBe("b3");
    await expect(joined.render(6, sheet)).rejects.toThrow(RangeError);
    joined.release();
    expect(released).toEqual(["a", "b"]);
  });
});

describe("openDocuments: i limiti prima di aprire", () => {
  const big = (name: string, bytes: number) => {
    const f = new File(["x"], name, { type: "application/pdf" });
    Object.defineProperty(f, "size", { value: bytes });
    return f;
  };
  it("troppi file insieme, contando quelli già aperti", async () => {
    const files = Array.from({ length: MAX_FILES + 1 }, (_, i) => big(`f${i}.pdf`, 10));
    await expect(openDocuments(files)).rejects.toThrow(`al massimo ${MAX_FILES} insieme`);
    await expect(openDocuments([big("a.pdf", 10)], { files: MAX_FILES, bytes: 0, pages: 1 })).rejects.toThrow(/al massimo/);
  });
  it("troppo peso in tutto, anche se ognuno entra nel limite", async () => {
    const half = MAX_FILE_BYTES / 2 + 1;
    await expect(openDocuments([big("a.pdf", half), big("b.pdf", half)])).rejects.toThrow(/insieme pesano troppo/);
    await expect(openDocuments([big("b.pdf", half)], { files: 1, bytes: half, pages: 1 })).rejects.toThrow(/insieme pesano troppo/);
  });
  it("un file solo troppo grande dice il suo motivo", async () => {
    await expect(openDocuments([big("a.pdf", MAX_FILE_BYTES + 1)])).rejects.toThrow(/Il file pesa troppo/);
  });
});

describe("shouldRotate", () => {
  it("foto orizzontale su foglio verticale: ruota", () => {
    expect(shouldRotate(4000, 3000, 2480, 3508)).toBe(true);
  });
  it("stesso orientamento: non ruota", () => {
    expect(shouldRotate(3000, 4000, 2480, 3508)).toBe(false);
    expect(shouldRotate(842, 595, 3508, 2480)).toBe(false);
  });
  it("sorgente quadrata: non ruota", () => {
    expect(shouldRotate(1000, 1000, 2480, 3508)).toBe(false);
  });
});

describe("limiti", () => {
  const file = (name: string, type: string, size = 10) => {
    const f = new File(["x"], name, { type });
    Object.defineProperty(f, "size", { value: size });
    return f;
  };

  it("accetta PDF e foto entro il peso massimo", () => {
    expect(fileProblem(file("a.pdf", "application/pdf"))).toBeNull();
    expect(fileProblem(file("IMG_1.HEIC", ""))).toBeNull();
    expect(fileProblem(file("foto.jpg", "image/jpeg", MAX_FILE_BYTES))).toBeNull();
  });

  it("rifiuta altri tipi e file troppo pesanti", () => {
    expect(fileProblem(file("note.docx", "application/msword"))).toMatch(/PDF e foto/);
    // Formati che il browser decodifica ma di cui non si legge la misura prima
    for (const [name, type] of [["a.gif", "image/gif"], ["a.bmp", "image/bmp"], ["a.tiff", "image/tiff"], ["a.avif", "image/avif"], ["finto.jpg", "image/gif"]]) {
      expect(fileProblem(file(name, type))).toMatch(/PDF e foto/);
    }
    expect(fileProblem(file("big.pdf", "application/pdf", MAX_FILE_BYTES + 1))).toMatch(/200 MB/);
  });

  it("pagine: almeno una, al massimo MAX_PAGES", () => {
    expect(pagesProblem(0)).toMatch(/non ha pagine/);
    expect(pagesProblem(1)).toBeNull();
    expect(pagesProblem(MAX_PAGES)).toBeNull();
    expect(pagesProblem(MAX_PAGES + 1)).toMatch(/al massimo 100/);
  });
});

describe("openImage", () => {
  it("non decodifica un'immagine di cui non trova la misura", async () => {
    const decode = vi.fn();
    vi.stubGlobal("createImageBitmap", decode);
    try {
      // JPEG con soli metadati e poi i dati compressi, senza SOF
      const noSof = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0, ...new Array(32).fill(0)])], "x.jpg", { type: "image/jpeg" });
      await expect(openImage(noSof)).rejects.toThrow(/misure/);
      const gif = new File([new TextEncoder().encode("GIF89a" + "\0".repeat(40))], "x.jpg", { type: "image/jpeg" });
      await expect(openImage(gif)).rejects.toThrow(/misure/);
      expect(decode).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("borrowCopy: le copie per l'anteprima, al massimo due", () => {
  const fake = () => {
    const b = { close: vi.fn() } as unknown as ImageBitmap & { close: ReturnType<typeof vi.fn> };
    return b;
  };
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("la terza foto chiude la copia usata meno di recente, non quella in uso", async () => {
    const [a, b, c] = [fake(), fake(), fake()];
    const [ka, kb, kc] = [{}, {}, {}];
    borrowCopy(ka, async () => a).done();
    const inUse = borrowCopy(kb, async () => b);
    borrowCopy(kc, async () => c).done();
    await settle();
    expect(a.close).toHaveBeenCalledTimes(1);
    expect(b.close).not.toHaveBeenCalled();
    // Riusata: non si rifà
    const make = vi.fn(async () => fake());
    borrowCopy(kc, make).done();
    expect(make).not.toHaveBeenCalled();
    // Scartata mentre la si disegna: si chiude solo a fine disegno
    borrowCopy({}, async () => fake()).done();
    borrowCopy({}, async () => fake()).done();
    await settle();
    expect(b.close).not.toHaveBeenCalled();
    inUse.done();
    await settle();
    expect(b.close).toHaveBeenCalledTimes(1);
  });

  it("una copia non riuscita non resta in cache", async () => {
    const key = {};
    const failed = borrowCopy(key, async () => Promise.reject(new Error("rotta")));
    await expect(failed.bitmap).rejects.toThrow("rotta");
    failed.done();
    const ok = fake();
    const again = borrowCopy(key, async () => ok);
    expect(await again.bitmap).toBe(ok);
    again.done();
  });
});

describe("withCrops: i pixel della foto ritagliata", () => {
  const image = (width: number, height: number, dpi: number): PageDocument => ({
    pages: 1,
    pixels: { width, height, dpi },
    render: () => Promise.reject(new Error("non serve")),
    measure: () => Promise.reject(new Error("non serve")),
    release: () => undefined,
  });

  it("conta quelli della foto, non quelli del ritaglio a 300 dpi", () => {
    // Uno screenshot del Mac a 144 dpi, ritagliato a metà
    expect(withCrops(image(2880, 1800, 144), { 1: image(3000, 3750, 300) }).pixels).toEqual({ width: 1440, height: 1800, dpi: 144 });
    expect(withCrops(image(4032, 3024, 300), { 1: image(2000, 3024, 300) }).pixels).toEqual({ width: 2000, height: 3024, dpi: 300 });
  });

  it("senza ritaglio restano quelli della foto", () => {
    expect(withCrops(image(2880, 1800, 144), {}).pixels).toEqual({ width: 2880, height: 1800, dpi: 144 });
  });
});
