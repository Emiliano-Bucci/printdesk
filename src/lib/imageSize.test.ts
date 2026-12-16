import { describe, expect, it, vi } from "vitest";
import { MAX_HEIC_META_BYTES, MAX_JPEG_SCAN_BYTES, MAX_SCAN_STEPS, pngSize, readImageDpi, readImageSize, webpSize } from "./imageSize";

const bytes = (...parts: (number[] | string)[]): Uint8Array<ArrayBuffer> =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const be16 = (n: number) => [(n >>> 8) & 255, n & 255];
const le16 = (n: number) => [n & 255, (n >>> 8) & 255];
const le24 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];

const png = (w: number, h: number) =>
  bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], be32(13), "IHDR", be32(w), be32(h), [8, 2, 0, 0, 0]);

/** JPEG con un APP0 davanti, un riempitivo 0xFF e poi il SOF2 (progressivo) */
const jpeg = (w: number, h: number) =>
  bytes(
    [0xff, 0xd8],
    [0xff, 0xe0],
    be16(16),
    "JFIF",
    [0, 1, 1, 0, 0, 1, 0, 1, 0, 0],
    [0xff, 0xff, 0xc2],
    be16(17),
    [8],
    be16(h),
    be16(w),
    [3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1],
  );

const size = (b: Uint8Array<ArrayBuffer>) => readImageSize(new Blob([b]));

const ispe = (w: number, h: number) => bytes(be32(20), "ispe", [0, 0, 0, 0], be32(w), be32(h));
/** HEIC: ftyp, poi eventuali altri box, poi meta con le proprietà ispe */
const heic = (props: Uint8Array<ArrayBuffer>[], before: BlobPart[] = []) => {
  const length = 12 + props.reduce((n, p) => n + p.length, 0);
  return new Blob([bytes(be32(24), "ftypheic", be32(0), "mif1heic"), ...before, bytes(be32(length), "meta", [0, 0, 0, 0]), ...props]);
};

describe("dimensioni dall'intestazione", () => {
  it("PNG", () => {
    expect(pngSize(png(4000, 3000))).toEqual({ width: 4000, height: 3000 });
    expect(pngSize(png(40000, 30000))).toEqual({ width: 40000, height: 30000 });
  });

  it("JPEG, saltando segmenti e riempitivi", async () => {
    expect(await size(jpeg(6000, 4000))).toEqual({ width: 6000, height: 4000 });
  });

  it("JPEG con il SOF dopo 9 APP1 da 64 KB: la misura si trova lo stesso", async () => {
    const app1 = bytes([0xff, 0xe1], be16(0xfffe), new Array(0xfffc).fill(0));
    const head = jpeg(30000, 30000);
    const file = new Blob([head.subarray(0, 2), ...new Array(9).fill(app1), head.subarray(2)]);
    expect(file.size).toBeGreaterThan(512 * 1024);
    expect(await readImageSize(file)).toEqual({ width: 30000, height: 30000 });
  });

  it("JPEG rovinato o senza SOF: niente misura, niente ciclo infinito", async () => {
    expect(await size(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
    expect(await size(bytes([0xff, 0xd8, 0x12, 0x34, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
    // Dati compressi (SOS) prima di qualunque SOF
    expect(await size(bytes([0xff, 0xd8, 0xff, 0xda], be16(8), [1, 1, 0, 0, 0x3f, 0], new Array(64).fill(0)))).toBeNull();
  });

  it("JPEG tutto 0xFF: niente misura, subito e con poche letture del file", async () => {
    const file = new Blob([bytes([0xff, 0xd8]), new Uint8Array(4 * 1024 * 1024).fill(0xff)]);
    const slice = vi.spyOn(Blob.prototype, "slice");
    try {
      const t = performance.now();
      expect(await readImageSize(file)).toBeNull();
      expect(performance.now() - t).toBeLessThan(1_000);
      expect(slice.mock.calls.length).toBeLessThan(10);
    } finally {
      slice.mockRestore();
    }
  });

  it("JPEG con troppi segmenti o con il SOF troppo in fondo: niente misura", async () => {
    const head = jpeg(800, 600);
    const tiny = bytes([0xff, 0xfe], be16(2));
    const many = new Blob([head.subarray(0, 2), ...new Array(MAX_SCAN_STEPS).fill(tiny), head.subarray(2)]);
    expect(await readImageSize(many)).toBeNull();
    const app1 = bytes([0xff, 0xe1], be16(0xfffe), new Array(0xfffc).fill(0));
    const count = Math.ceil(MAX_JPEG_SCAN_BYTES / app1.length);
    const far = new Blob([head.subarray(0, 2), ...new Array(count).fill(app1), head.subarray(2)]);
    expect(await readImageSize(far)).toBeNull();
    // Gli stessi segmenti, ma meno: la misura si trova
    const near = new Blob([head.subarray(0, 2), ...new Array(100).fill(tiny), head.subarray(2)]);
    expect(await readImageSize(near)).toEqual({ width: 800, height: 600 });
  });

  it("WebP nelle tre varianti", () => {
    const riff = (kind: string, body: number[]) => bytes("RIFF", be32(0), "WEBP", kind, be32(0), body);
    expect(webpSize(riff("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(1024), ...le16(768)]))).toEqual({
      width: 1024,
      height: 768,
    });
    const bits = (1024 - 1) | ((768 - 1) << 14);
    expect(webpSize(riff("VP8L", [0x2f, bits & 255, (bits >>> 8) & 255, (bits >>> 16) & 255, (bits >>> 24) & 255, 0, 0, 0, 0, 0]))).toEqual({
      width: 1024,
      height: 768,
    });
    expect(webpSize(riff("VP8X", [0, 0, 0, 0, ...le24(20000 - 1), ...le24(15000 - 1)]))).toEqual({
      width: 20000,
      height: 15000,
    });
  });

  it("HEIC: conta l'immagine più grande fra le proprietà ispe del box meta", async () => {
    expect(await readImageSize(heic([ispe(512, 512), ispe(4032, 3024), ispe(320, 240)]))).toEqual({ width: 4032, height: 3024 });
  });

  it("HEIC con il box meta dopo 1 MB di altri box: la misura si trova lo stesso", async () => {
    const free = [bytes(be32(1024 * 1024), "free"), new Uint8Array(1024 * 1024 - 8)];
    expect(await readImageSize(heic([ispe(30000, 30000)], free))).toEqual({ width: 30000, height: 30000 });
  });

  it("HEIC senza ispe o con un meta troppo grande: niente misura", async () => {
    expect(await readImageSize(heic([]))).toBeNull();
    const huge = new Blob([bytes(be32(24), "ftypheic", be32(0), "mif1heic"), bytes(be32(MAX_HEIC_META_BYTES + 16), "meta"), new Uint8Array(MAX_HEIC_META_BYTES + 8)]);
    expect(await readImageSize(huge)).toBeNull();
  });

  it("HEIC con troppi box prima di meta: niente misura", async () => {
    const free = bytes(be32(8), "free");
    expect(await readImageSize(heic([ispe(800, 600)], new Array(MAX_SCAN_STEPS).fill(free)))).toBeNull();
    expect(await readImageSize(heic([ispe(800, 600)], new Array(100).fill(free)))).toEqual({ width: 800, height: 600 });
  });

  it("GIF, BMP, TIFF, AVIF senza ispe e file che non sono immagini non hanno misura", async () => {
    expect(await size(bytes("GIF89a", le16(100), le16(100), new Array(32).fill(0)))).toBeNull();
    expect(await size(bytes("BM", new Array(52).fill(0)))).toBeNull();
    expect(await size(bytes([0x49, 0x49, 0x2a, 0], new Array(32).fill(0)))).toBeNull();
    expect(await size(bytes(be32(24), "ftypavif", be32(0), "mif1avif"))).toBeNull();
    expect(await size(bytes("%PDF-1.7 qualcosa di lungo abbastanza"))).toBeNull();
    expect(await size(new Uint8Array(0))).toBeNull();
  });

  it("legge solo l'inizio del file", async () => {
    const big = new Blob([png(30000, 30000), new Uint8Array(2 * 1024 * 1024)]);
    expect(await readImageSize(big)).toEqual({ width: 30000, height: 30000 });
  });
});

describe("dpi scritti nel file", () => {
  const dpi = (...parts: Uint8Array<ArrayBuffer>[]) => readImageDpi(new Blob(parts));
  /** png() senza il CRC dell'IHDR: qui serve, i blocchi dopo si trovano contando */
  const pngFull = () => bytes([...png(10, 10)], be32(0));
  const chunk = (type: string, body: number[]) => bytes(be32(body.length), type, body, be32(0));
  /** pHYs: pixel per metro in x e y, poi l'unità */
  const phys = (ppm: number, unit = 1) => chunk("pHYs", [...be32(ppm), ...be32(ppm), unit]);
  const jfif = (unit: number, x: number) =>
    bytes([0xff, 0xd8, 0xff, 0xe0], be16(16), "JFIF", [0, 1, 1, unit], be16(x), be16(x), [0, 0], [0xff, 0xc0], be16(11), [8], be16(10), be16(10), [1, 1, 0x11, 0]);
  /**
   * EXIF: XResolution (razionale) e ResolutionUnit, little endian o big endian.
   * `ifd`, `count` e `at` (dove sta il razionale) si possono rompere apposta.
   */
  const exif = (num: number, den: number, unit: number, { big = false, ifd = 8, count = 2, at = 38 } = {}) => {
    const w16 = (n: number) => (big ? [...be16(n)] : [...le16(n)]);
    const w32 = (n: number) => {
      const le = [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
      return big ? le.reverse() : le;
    };
    // TIFF: intestazione (8), IFD con 2 voci (2 + 24 + 4), poi il razionale a 38
    const tiff = [...(big ? "MM" : "II").split("").map((c) => c.charCodeAt(0)), ...w16(42), ...w32(ifd), ...w16(count),
      ...w16(0x011a), ...w16(5), ...w32(1), ...w32(at),
      ...w16(0x0128), ...w16(3), ...w32(1), ...w16(unit), 0, 0,
      ...w32(0), ...w32(num), ...w32(den)];
    return bytes([0xff, 0xd8, 0xff, 0xe1], be16(2 + 6 + tiff.length), "Exif", [0, 0], tiff, [0xff, 0xc0], be16(11), [8], be16(10), be16(10), [1, 1, 0x11, 0]);
  };

  it("PNG: il blocco pHYs in metri; 72 e senza unità non contano", async () => {
    expect(await dpi(pngFull(), phys(5906))).toBe(150);
    expect(await dpi(pngFull(), phys(2835))).toBeNull();
    expect(await dpi(pngFull(), phys(5906, 0))).toBeNull();
    expect(await dpi(pngFull())).toBeNull();
  });
  it("JPEG: JFIF in pollici o centimetri, EXIF prima di JFIF", async () => {
    expect(await dpi(jfif(1, 200))).toBe(200);
    expect(await dpi(jfif(2, 118))).toBe(300);
    expect(await dpi(jfif(1, 72))).toBeNull();
    expect(await dpi(exif(600, 2, 2))).toBe(300);
    expect(await dpi(exif(1000, 10, 3))).toBe(254);
    expect(await dpi(exif(72, 1, 2))).toBeNull();
  });
  it("EXIF big endian (Motorola)", async () => {
    expect(await dpi(exif(600, 2, 2, { big: true }))).toBe(300);
  });
  it("troppo pochi o troppi: sotto i 50 null, sopra i 2400 si tiene 2400", async () => {
    expect(await dpi(jfif(1, 5))).toBeNull();
    expect(await dpi(jfif(1, 9000))).toBe(2400);
  });
  it("EXIF rotto: IFD o razionale fuori dal blocco, voci che non ci sono, denominatore 0", async () => {
    expect(await dpi(exif(600, 2, 2, { ifd: 5000 }))).toBeNull();
    expect(await dpi(exif(600, 2, 2, { at: 5000 }))).toBeNull();
    // Il conteggio dice 65535 voci: si leggono solo quelle che ci sono
    expect(await dpi(exif(600, 2, 2, { count: 0xffff }))).toBe(300);
    expect(await dpi(exif(600, 0, 2))).toBeNull();
  });
  it("pHYs troncato: null", async () => {
    const cut = phys(5906).slice(0, 12);
    expect(await dpi(pngFull(), cut)).toBeNull();
  });
});
