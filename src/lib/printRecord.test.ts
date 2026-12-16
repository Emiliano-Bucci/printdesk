// Il record di una stampa archiviata (T3): quello che finisce in
// impostazioni.json e che la ristampa rilegge.
import { describe, expect, it } from "vitest";
import type { Capabilities } from "../api";
import { choicesFor, type PrintSettings } from "./printOptions";
import { parsePrintRecord, toPrintRecord } from "./printRecord";
import type { PrintRequest } from "./usePrintRun";

const caps: Capabilities = {
  jpeg: true,
  media: [{ keyword: "iso_a4_210x297mm", widthHmm: 21000, heightHmm: 29700 }],
  defaultMedia: "iso_a4_210x297mm",
  mediaTypes: ["stationery"],
  defaultMediaType: "stationery",
  qualities: ["draft", "normal", "high"],
  defaultQuality: "normal",
  color: true,
  monochrome: true,
};

const settings: PrintSettings = {
  media: "iso_a4_210x297mm",
  mediaType: "stationery",
  quality: "high",
  color: false,
  copies: 2,
  borderless: false,
  duplex: true,
};

const request: PrintRequest = {
  files: [new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "relazione.pdf", { type: "application/pdf" })],
  pages: 5,
  order: [3, 1, 2],
  fit: "fill",
  turns: { 1: 1, 3: 2 },
  settings,
  choices: choicesFor(caps),
  duplex: { reverse: true, upsideDown: false },
};

// T3/AC1
describe("printRecord andata e ritorno", () => {
  it("toPrintRecord tiene solo version, impostazioni, pagine, ordine, adattamento, rotazioni e fronte/retro", () => {
    const record = toPrintRecord(request);
    expect(record).toEqual({
      version: 1,
      settings,
      pages: 5,
      order: [3, 1, 2],
      fit: "fill",
      turns: { "1": 1, "3": 2 },
      duplex: { reverse: true, upsideDown: false },
    });
    // Niente file né capacità della stampante
    expect(Object.keys(record).sort()).toEqual(["duplex", "fit", "order", "pages", "settings", "turns", "version"]);
    // Le rotazioni con le chiavi di testo, come le scrive JSON
    expect(Object.keys(record.turns)).toEqual(["1", "3"]);
    expect(Object.values(record.turns)).toEqual([1, 2]);
  });

  it("parsePrintRecord rilegge uguale il JSON del record", () => {
    const record = toPrintRecord(request);
    expect(parsePrintRecord(JSON.stringify(record))).toEqual(record);
  });

  it("senza adattamento, rotazioni e fronte/retro: Adatta, nessuna rotazione e null, anche dopo il JSON", () => {
    const record = toPrintRecord({ ...request, fit: undefined, turns: undefined, duplex: null });
    expect(record).toEqual({ version: 1, settings, pages: 5, order: [3, 1, 2], fit: "fit", turns: {}, duplex: null });
    expect(parsePrintRecord(JSON.stringify(record))).toEqual(record);
  });
});

// T3/AC2
describe("printRecord versione vecchia e campi mancanti", () => {
  it("un testo che non è JSON dà null, senza eccezioni", () => {
    for (const text of ["", "non è json", "{rotto", "{\"version\": 1,"]) {
      expect(() => parsePrintRecord(text)).not.toThrow();
      expect(parsePrintRecord(text)).toBeNull();
    }
  });

  it("un JSON senza version dà un record senza version, con gli altri campi", () => {
    const text = JSON.stringify({ settings, pages: 3, order: [1, 2, 3] });
    const record = parsePrintRecord(text);
    expect(record).toEqual({ settings, pages: 3, order: [1, 2, 3] });
    expect(record).not.toHaveProperty("version");
  });

  it("i campi mancanti restano fuori", () => {
    expect(parsePrintRecord(JSON.stringify({ version: 1, pages: 2 }))).toEqual({ version: 1, pages: 2 });
    expect(parsePrintRecord(JSON.stringify({ version: 1, order: [2, 1], fit: "actual" }))).toEqual({
      version: 1,
      order: [2, 1],
      fit: "actual",
    });
  });

  it("i campi di tipo sbagliato restano fuori, senza eccezioni", () => {
    const text = JSON.stringify({
      version: 1,
      settings: "A4",
      pages: "tre",
      order: [1, "2"],
      fit: 7,
      turns: "no",
      duplex: "sì",
    });
    expect(() => parsePrintRecord(text)).not.toThrow();
    expect(parsePrintRecord(text)).toEqual({ version: 1 });
  });

  it("version di tipo sbagliato resta fuori, gli altri campi buoni restano", () => {
    const text = JSON.stringify({ version: "1", pages: 4, turns: { "2": 1 }, duplex: null });
    expect(parsePrintRecord(text)).toEqual({ pages: 4, turns: { "2": 1 }, duplex: null });
  });

  it("un JSON che non è un oggetto non lancia eccezioni e non dà campi", () => {
    for (const text of ["42", "null", "[]", "\"testo\"", "true"]) {
      expect(() => parsePrintRecord(text)).not.toThrow();
      const record = parsePrintRecord(text);
      // null o un record vuoto: in nessuno dei due c'è qualcosa da usare
      expect(record === null || Object.keys(record).length === 0).toBe(true);
    }
  });
});
