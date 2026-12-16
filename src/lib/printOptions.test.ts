import { describe, expect, it } from "vitest";
import { FramedPage, PAGE_HEADER_BYTES, type Capabilities } from "../api";
import {
  borderlessMatters,
  choicesFor,
  canBorderless,
  defaultSettings,
  genericMediaLabel,
  sheetSummary,
  summary,
  toPrintOptions,
  validateSettings,
} from "./printOptions";

// Valori letti dalla HP OfficeJet 3833 vera con ipptool (2026-12-15), ridotti
const officejet: Capabilities = {
  jpeg: true,
  media: [
    { keyword: "na_executive_7.25x10.5in", widthHmm: 18415, heightHmm: 26670 },
    { keyword: "na_letter_8.5x11in", widthHmm: 21590, heightHmm: 27940 },
    { keyword: "iso_a5_148x210mm", widthHmm: 14800, heightHmm: 21000 },
    { keyword: "iso_a4_210x297mm", widthHmm: 21000, heightHmm: 29700 },
    { keyword: "om_small-photo_100x150mm", widthHmm: 10000, heightHmm: 15000 },
    { keyword: "iso_dl_110x220mm", widthHmm: 11000, heightHmm: 22000 },
  ],
  defaultMedia: "iso_a4_210x297mm",
  mediaTypes: ["stationery", "photographic-glossy", "com.hp.specialty-glossy", "com.hp.specialty-matte"],
  defaultMediaType: "stationery",
  qualities: ["draft", "normal", "high"],
  defaultQuality: "normal",
  color: true,
  monochrome: true,
};

describe("choicesFor", () => {
  it("offre solo quello che la stampante dichiara, nell'ordine del menu", () => {
    const c = choicesFor(officejet);
    expect(c.media.map((m) => m.label)).toEqual([
      "A4 · 21 × 29,7 cm",
      "A5 · 14,8 × 21 cm",
      "Foto 10 × 15 cm",
      "Lettera (USA)",
      "Busta DL",
    ]);
    expect(c.otherMedia.map((m) => m.label)).toEqual(["Executive · 18,4 × 26,7 cm"]);
    expect(c.mediaTypes.map((t) => t.label)).toEqual([
      "Carta comune",
      "Fotografica lucida",
      "Speciale lucida (brochure)",
      "Speciale opaca (brochure)",
    ]);
    expect(c.qualities.map((q) => q.label)).toEqual(["Bozza", "Normale", "Alta"]);
  });

  it("offre anche i tipi di carta sconosciuti, con un nome generico", () => {
    const c = choicesFor({ ...officejet, mediaTypes: ["com.hp.advanced-photo", "stationery", "cardstock"] });
    expect(c.mediaTypes).toEqual([
      { value: "stationery", label: "Carta comune" },
      { value: "com.hp.advanced-photo", label: "Advanced photo" },
      { value: "cardstock", label: "Cardstock" },
    ]);
  });
});

describe("defaultSettings", () => {
  it("parte dai valori predefiniti della stampante", () => {
    expect(defaultSettings(choicesFor(officejet))).toEqual({
      media: "iso_a4_210x297mm",
      mediaType: "stationery",
      quality: "normal",
      color: true,
      copies: 1,
      borderless: false,
      duplex: false,
    });
  });

  it("tiene le scelte dell'ultima volta se valgono ancora", () => {
    const s = defaultSettings(choicesFor(officejet), { media: "om_small-photo_100x150mm", color: false, copies: 3, quality: "high" });
    expect(s).toMatchObject({ media: "om_small-photo_100x150mm", color: false, copies: 3, quality: "high" });
  });

  it("scarta le scelte che la stampante non accetta più", () => {
    const s = defaultSettings(choicesFor({ ...officejet, color: false }), { media: "jpn_hagaki_100x148mm", color: true, copies: 500 });
    expect(s).toMatchObject({ media: "iso_a4_210x297mm", color: false, copies: 99 });
  });
});

describe("validateSettings", () => {
  const ok = defaultSettings(choicesFor(officejet));
  it("accetta le impostazioni predefinite", () => {
    expect(validateSettings(ok, choicesFor(officejet))).toBeNull();
  });
  it("spiega cosa non va", () => {
    expect(validateSettings({ ...ok, media: "na_legal_8.5x14in" }, choicesFor(officejet))).toMatch(/formato/);
    expect(validateSettings({ ...ok, mediaType: "cardstock" }, choicesFor(officejet))).toMatch(/tipo di carta/);
    expect(validateSettings({ ...ok, copies: 0 }, choicesFor(officejet))).toMatch(/copie/);
    expect(validateSettings(ok, choicesFor({ ...officejet, color: false }))).toMatch(/colori/);
    expect(validateSettings({ ...ok, color: false }, choicesFor({ ...officejet, monochrome: false }))).toMatch(/bianco e nero/);
    expect(validateSettings(ok, choicesFor({ ...officejet, jpeg: false }))).toMatch(/JPEG/);
    expect(validateSettings({ ...ok, quality: "high" }, choicesFor({ ...officejet, qualities: ["normal"] }))).toMatch(/qualità/);
  });
});

describe("senza bordi", () => {
  const photo = (mediaTypes: string[] | null) => ({ keyword: "om_small-photo_100x150mm", widthHmm: 10000, heightHmm: 15000, mediaTypes });
  const caps = { ...officejet, zeroMargins: true };
  const c = choicesFor(caps, [photo(["photographic-glossy"]), { ...photo(null), keyword: "iso_a4_210x297mm" }]);
  const s = { ...defaultSettings(c), borderless: true, mediaType: "photographic-glossy" };
  it("solo con le carte che la stampante dichiara, e con il loro tipo", () => {
    expect(canBorderless({ ...s, media: "om_small-photo_100x150mm" }, c)).toBe(true);
    expect(canBorderless({ ...s, media: "om_small-photo_100x150mm", mediaType: "stationery" }, c)).toBe(false);
    expect(canBorderless({ ...s, media: "iso_a4_210x297mm", mediaType: "stationery" }, c)).toBe(true);
    expect(canBorderless({ ...s, media: "iso_a5_148x210mm" }, c)).toBe(false);
    expect(canBorderless({ ...s, media: "iso_a4_210x297mm", mediaType: "envelope" }, c)).toBe(false);
  });
  it("la scelta resta, ma su un formato che non lo permette si stampa con i bordi", () => {
    expect(toPrintOptions({ ...s, media: "om_small-photo_100x150mm" }, c, "F.jpg").borderless).toBe(true);
    expect(toPrintOptions({ ...s, media: "iso_a5_148x210mm" }, c, "F.jpg").borderless).toBe(false);
  });
  it("le carte si chiedono solo per i formati piccoli o la carta fotografica", () => {
    const base = choicesFor(caps);
    const plain = { media: "iso_a4_210x297mm", mediaType: "stationery" };
    expect(borderlessMatters(plain, base)).toBe(false);
    expect(borderlessMatters({ ...plain, mediaType: "photographic-glossy" }, base)).toBe(true);
    expect(borderlessMatters({ ...plain, media: "iso_a5_148x210mm" }, base)).toBe(true);
    expect(borderlessMatters({ ...plain, media: "om_small-photo_100x150mm" }, base)).toBe(true);
    // La stampante non sa togliere i margini: non si chiede niente
    expect(borderlessMatters({ ...plain, media: "om_small-photo_100x150mm" }, choicesFor(officejet))).toBe(false);
  });
  it("le capacità salvate da una versione precedente non hanno il senza bordi", () => {
    expect(choicesFor(officejet)).toMatchObject({ zeroMargins: false, borderless: [] });
  });
});

describe("toPrintOptions e summary", () => {
  it("porta le misure del formato scelto", () => {
    const s = { ...defaultSettings(choicesFor(officejet)), media: "om_small-photo_100x150mm" };
    expect(toPrintOptions(s, choicesFor(officejet), "Foto.jpg")).toEqual({
      widthHmm: 10000,
      heightHmm: 15000,
      mediaType: "stationery",
      quality: "normal",
      color: true,
      jobName: "Foto.jpg",
      borderless: false,
    });
  });
  it("riassume come il disegno", () => {
    expect(summary(defaultSettings(choicesFor(officejet)), choicesFor(officejet), 3)).toBe("3 pagine · a colori · A4 · carta comune");
    expect(summary({ ...defaultSettings(choicesFor(officejet)), copies: 2, color: false }, choicesFor(officejet), 1)).toBe(
      "1 pagina · 2 copie · bianco e nero · A4 · carta comune",
    );
  });
  it("dice fronte/retro e senza bordi solo quando valgono", () => {
    const c = choicesFor({ ...officejet, zeroMargins: true }, [
      { keyword: "om_small-photo_100x150mm", widthHmm: 10000, heightHmm: 15000, mediaTypes: null },
    ]);
    const s = { ...defaultSettings(c), duplex: true, borderless: true };
    expect(summary(s, c, 1)).toBe("1 pagina · a colori · A4 · carta comune");
    expect(summary({ ...s, media: "om_small-photo_100x150mm" }, c, 2)).toBe(
      "2 pagine · fronte/retro · a colori · Foto 10 × 15 cm · senza bordi · carta comune",
    );
  });
  it("nomi generici leggibili", () => {
    expect(genericMediaLabel({ keyword: "na_index-4x6_4x6in", widthHmm: 10160, heightHmm: 15240 })).toBe(
      "Index 4x6 · 10,2 × 15,2 cm",
    );
  });
});

describe("sheetSummary", () => {
  const c = choicesFor(officejet);
  const base = defaultSettings(c);

  it("dice quanti fogli escono, e come", () => {
    expect(sheetSummary(base, c, [1, 2])).toEqual({ head: "2 pagine, solo fronte, a colori: 2 fogli A4.", copies: null });
    expect(sheetSummary({ ...base, color: false }, c, [3])).toEqual({ head: "1 pagina, solo fronte, in bianco e nero: 1 foglio A4.", copies: null });
  });

  it("fronte e retro con le copie: i fogli sono la metà, e le copie escono in ordine", () => {
    expect(sheetSummary({ ...base, copies: 2, duplex: true }, c, [1, 2])).toEqual({
      head: "2 copie di 2 pagine, fronte e retro, a colori: 2 fogli A4.",
      copies: "Le copie escono già in ordine (1-2, 1-2).",
    });
    // Pagine dispari: l'ultimo foglio ha il retro bianco
    expect(sheetSummary({ ...base, duplex: true }, c, [1, 2, 3]).head).toBe("3 pagine, fronte e retro, a colori: 2 fogli A4.");
  });

  it("un ordine lungo non entra nella frase", () => {
    expect(sheetSummary({ ...base, copies: 3 }, c, [5, 1, 3, 2, 4]).copies).toBe("Le copie escono già in ordine.");
  });
});

describe("FramedPage", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const opts = toPrintOptions(defaultSettings(choicesFor(officejet)), choicesFor(officejet), "Città.pdf");
  const read = (buffer: ArrayBuffer) => {
    const body = new Uint8Array(buffer);
    const len = new DataView(buffer).getUint32(0, true);
    return { len, header: JSON.parse(new TextDecoder().decode(body.slice(4, 4 + len))), jpeg: [...body.slice(4 + len)] };
  };

  it("lunghezza, intestazione JSON e JPEG in un solo blocco", async () => {
    const page = await FramedPage.from(new Blob([jpeg]));
    const { len, header, jpeg: rest } = read(page.frame({ host: "192.168.1.20" }, opts));
    expect(len).toBe(PAGE_HEADER_BYTES);
    expect(header.target.host).toBe("192.168.1.20");
    expect(header.options.jobName).toBe("Città.pdf");
    expect(rest).toEqual([...jpeg]);
  });

  it("un'intestazione più corta della precedente non lascia avanzi", async () => {
    const page = await FramedPage.from(new Blob([jpeg]));
    page.frame({ host: "192.168.1.20" }, { ...opts, jobName: "x".repeat(200) });
    const { header, jpeg: rest } = read(page.frame({ host: "192.168.1.20" }, { ...opts, jobName: "corto" }));
    expect(header.options.jobName).toBe("corto");
    expect(rest).toEqual([...jpeg]);
  });

  it("un'intestazione che non sta nel suo spazio si rifiuta", async () => {
    const page = await FramedPage.from(new Blob([jpeg]));
    expect(() => page.frame({ host: "h" }, { ...opts, jobName: "\u0001".repeat(800) })).toThrow(/troppo lunga/);
  });
});
