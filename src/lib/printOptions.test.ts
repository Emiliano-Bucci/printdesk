import { describe, expect, it } from "vitest";
import { framePage, type Capabilities } from "../api";
import {
  choicesFor,
  defaultSettings,
  genericMediaLabel,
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
    expect(c.qualities.map((q) => q.label)).toEqual(["Bozza", "Normale", "Migliore"]);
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
    });
  });
  it("riassume come il disegno", () => {
    expect(summary(defaultSettings(choicesFor(officejet)), choicesFor(officejet), 3)).toBe("3 pagine · a colori · A4 · carta comune");
    expect(summary({ ...defaultSettings(choicesFor(officejet)), copies: 2, color: false }, choicesFor(officejet), 1)).toBe(
      "1 pagina · 2 copie · bianco e nero · A4 · carta comune",
    );
  });
  it("nomi generici leggibili", () => {
    expect(genericMediaLabel({ keyword: "na_index-4x6_4x6in", widthHmm: 10160, heightHmm: 15240 })).toBe(
      "Index 4x6 · 10,2 × 15,2 cm",
    );
  });
});

describe("framePage", () => {
  it("lunghezza, intestazione JSON e JPEG in un solo blocco", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const opts = toPrintOptions(defaultSettings(choicesFor(officejet)), choicesFor(officejet), "Città.pdf");
    const body = new Uint8Array(await framePage({ host: "192.168.1.33" }, opts, new Blob([jpeg])));
    const len = new DataView(body.buffer).getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(body.slice(4, 4 + len)));
    expect(header.target.host).toBe("192.168.1.33");
    expect(header.options.jobName).toBe("Città.pdf");
    expect([...body.slice(4 + len)]).toEqual([...jpeg]);
  });
});
