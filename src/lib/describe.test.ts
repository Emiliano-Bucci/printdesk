import { describe as suite, expect, it } from "vitest";
import type { PrinterStatus } from "../api";
import { blockingAlerts, describe, describeInks, formatContact, printNotice } from "./describe";

// Valori letti dalla HP OfficeJet 3833 vera con ipptool, il 2026-12-15
const officejet: PrinterStatus = {
  state: "idle",
  reasons: [{ keyword: "media-empty", severity: "report" }],
  message: null,
  markers: [
    { name: "tri-color ink", kind: "color", colors: ["#00FFFF", "#FF00FF", "#FFFF00"], level: 20, lowLevel: 1 },
    { name: "black ink", kind: "black", colors: ["#000000"], level: 30, lowLevel: 1 },
  ],
  mediaReady: [],
  defaultMedia: "A4",
  name: "HP OfficeJet 3830 series [000001]",
  model: "HP OfficeJet 3830 series",
  moreInfoUrl: null,
  uuid: null,
  uri: "ipp://192.168.1.20:631/ipp/print",
  powerSave: false,
  checkedAt: 0,
};

suite("describe", () => {
  it("vassoio vuoto da ferma: Serve carta, senza colore di errore", () => {
    const d = describe(officejet);
    expect(d.word).toBe("Serve carta.");
    expect(d.stopped).toBe(false);
    const paper = d.alerts.find((a) => a.id === "paper");
    expect(paper?.stops).toBe(false);
    expect(paper?.heading).toEqual(["Carica", "la carta"]);
  });

  it("nero prima della tricromia, avviso sotto il 20%", () => {
    const d = describe(officejet);
    expect(d.inks.map((i) => i.label)).toEqual(["Nero", "Tricromia"]);
    expect(d.inks[0].low).toBe(false);
    expect(d.inks[1].low).toBe(true);
    expect(d.inks[1].note).toContain("serve una HP 302");
    expect(d.alerts.find((a) => a.id === "low-ink")?.action).toContain("Tricromia al 20%");
    expect(blockingAlerts(d).map((a) => a.id)).toEqual(["paper"]);
  });

  it("tutto a posto: Pronta", () => {
    const d = describe({ ...officejet, reasons: [], markers: [officejet.markers[1]] });
    expect(d.word).toBe("Pronta.");
    expect(d.detail).toBe("Carta A4 nel vassoio, sportelli chiusi.");
    expect(d.alerts).toEqual([]);
  });

  it("in stampa e ferma", () => {
    expect(describe({ ...officejet, reasons: [], state: "processing" }).word).toBe("In stampa.");
    const jam = describe({ ...officejet, state: "stopped", reasons: [{ keyword: "media-jam", severity: "error" }] });
    expect(jam.word).toBe("In pausa.");
    expect(jam.stopped).toBe(true);
    expect(jam.alerts[0]).toMatchObject({ id: "jam", stops: true });
  });

  it("livello sconosciuto: niente percentuale né stima", () => {
    const [ink] = describeInks([{ ...officejet.markers[1], level: null }]);
    expect(ink.low).toBe(false);
    expect(ink.note).toBeNull();
  });
});

suite("formatContact", () => {
  it("oggi e ieri", () => {
    const now = new Date(2026, 11, 15, 12, 0).getTime();
    expect(formatContact(new Date(2026, 11, 15, 9, 41).getTime(), now)).toBe("oggi alle 9:41");
    expect(formatContact(new Date(2026, 11, 14, 18, 5).getTime(), now)).toBe("ieri alle 18:05");
  });
});

suite("printNotice", () => {
  const ok = officejet.markers.map((m) => ({ ...m, level: 80 }));
  const of = (over: Partial<PrinterStatus>) => printNotice(describe({ ...officejet, reasons: [], markers: ok, ...over }));

  it("niente da dire con la stampante a posto", () => expect(of({})).toBeNull());

  it("l'inchiostro basso in ambra, con le pagine se la cartuccia è una", () => {
    expect(of({ markers: [{ ...ok[0], level: 12 }, ok[1]] })).toEqual({ text: "Colore quasi finito: circa 20 pagine", stops: false });
    expect(of({ markers: ok.map((m) => ({ ...m, level: 10 })) })).toEqual({ text: "Inchiostro quasi finito", stops: false });
  });

  it("quello che ferma la stampante viene prima dell'inchiostro", () => {
    const low = ok.map((m) => ({ ...m, level: 10 }));
    expect(of({ state: "stopped", reasons: [{ keyword: "media-empty", severity: "error" }], markers: low })).toEqual({
      text: "Carta finita: metti fogli A4 nel vassoio",
      stops: true,
    });
    expect(of({ reasons: [{ keyword: "media-empty", severity: "report" }], markers: low })?.stops).toBe(false);
  });
});

suite("due cartucce vuote", () => {
  const black = { name: "black ink", kind: "black" as const, colors: ["#000000"], level: 0, lowLevel: 1 };
  const color = { name: "tri-color ink", kind: "color" as const, colors: ["#00FFFF", "#FF00FF", "#FFFF00"], level: 0, lowLevel: 1 };

  it.each([
    ["prima la tricromia", [color, black]],
    ["prima la nera", [black, color]],
  ])("un solo avviso al plurale, %s", (_, markers) => {
    const status: PrinterStatus = {
      state: "stopped",
      reasons: [{ keyword: "marker-supply-empty", severity: "error" }],
      message: null,
      markers,
      mediaReady: [],
      defaultMedia: "A4",
      name: null,
      model: null,
      moreInfoUrl: null,
      uuid: null,
      uri: "ipp://192.168.1.20:631/ipp/print",
      powerSave: false,
      checkedAt: 0,
    };
    const empty = describe(status).alerts.filter((a) => a.id === "empty");
    expect(empty).toHaveLength(1);
    expect(empty[0]).toMatchObject({ title: "Le cartucce sono vuote", action: "Cambiale per continuare a stampare.", heading: ["Cambia", "le cartucce"] });
  });
});
