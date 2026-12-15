import { describe, expect, it, vi } from "vitest";
import { fileProblem, MAX_FILE_BYTES, MAX_PAGES, openImage, pagePixels, pagesProblem, placement, shouldRotate } from "./pages";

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
    expect(rect([100, 100], [100, 200], { fill: true })).toEqual({ rotation: 0, x: -50, y: 0, width: 200, height: 200 });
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
