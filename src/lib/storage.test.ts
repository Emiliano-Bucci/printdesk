// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { DUPLEX_GUESS, loadCopyPreview, loadDuplex, loadPrinter, printerKey, saveCopyPreview, saveDuplex, type SavedPrinter } from "./storage";
import { loadKeepPrints, saveKeepPrints } from "./storage";

const save = (host: string, uuid: string | null = null) =>
  localStorage.setItem("printdesk.printer", JSON.stringify({ target: { host }, label: "OfficeJet 3830", uuid }));

const printer = (host: string, uuid: string | null = null): SavedPrinter => ({ target: { host, port: 631, path: "ipp/print" }, label: "OfficeJet", uuid });

beforeEach(() => localStorage.clear());

describe("loadPrinter", () => {
  it("la stampante salvata, con l'uuid in una forma sola", () => {
    save("192.168.1.20", "urn:uuid:ABC");
    expect(loadPrinter()).toEqual<SavedPrinter>({
      target: { host: "192.168.1.20" },
      label: "OfficeJet 3830",
      uuid: "abc",
    });
    save("fd00::20");
    expect(loadPrinter()?.target.host).toBe("fd00::20");
    save("HP000000000001.local");
    expect(loadPrinter()?.target.host).toBe("HP000000000001.local");
  });

  it("un fe80:: o un indirizzo con la zona si dimentica: si riparte dalla ricerca", () => {
    for (const host of ["fe80::10", "[FE80::10]", "fe80::10%en0", "HP000000000001.local%en0"]) {
      save(host);
      expect(loadPrinter(), host).toBeNull();
      expect(localStorage.getItem("printdesk.printer"), host).toBeNull();
    }
  });

  it("niente salvato, o salvato male", () => {
    expect(loadPrinter()).toBeNull();
    localStorage.setItem("printdesk.printer", JSON.stringify({ label: "senza indirizzo" }));
    expect(loadPrinter()).toBeNull();
  });
});

it("la chiave della stampante: l'uuid, o l'indirizzo se non lo dichiara", () => {
  expect(printerKey(printer("192.168.1.20", "1c85"))).toBe("1c85");
  expect(printerKey(printer("192.168.1.20"))).toBe("192.168.1.20");
});

describe("fronte/retro salvato", () => {
  it("senza prova vale la stima; dopo, quello che si è salvato, per quella stampante", () => {
    const hp = printer("192.168.1.20", "urn:uuid:1");
    expect(loadDuplex(hp)).toEqual(DUPLEX_GUESS);
    saveDuplex(hp, { reverse: true, upsideDown: false, checked: true });
    // Stessa stampante a un altro indirizzo: la riconosce dall'uuid
    expect(loadDuplex(printer("192.168.1.21", "urn:uuid:1"))).toEqual({ reverse: true, upsideDown: false, checked: true });
    expect(loadDuplex(printer("192.168.1.22"))).toEqual(DUPLEX_GUESS);
  });

  it("un valore rovinato vale come nessuna prova", () => {
    const hp = printer("192.168.1.20");
    localStorage.setItem("printdesk.duplex", "[1,2]");
    expect(loadDuplex(hp)).toEqual(DUPLEX_GUESS);
    localStorage.setItem("printdesk.duplex", JSON.stringify({ "192.168.1.20": { reverse: "sì", checked: 1 } }));
    expect(loadDuplex(hp)).toEqual(DUPLEX_GUESS);
    localStorage.setItem("printdesk.duplex", "{non è json");
    expect(loadDuplex(hp)).toEqual(DUPLEX_GUESS);
  });

  it("solo le chiavi salvate: un nome come constructor non legge l'oggetto", () => {
    localStorage.setItem("printdesk.duplex", "{}");
    expect(loadDuplex(printer("constructor"))).toEqual(DUPLEX_GUESS);
    expect(loadDuplex(printer("192.168.1.20", "__proto__"))).toEqual(DUPLEX_GUESS);
  });
});

describe("loadCopyPreview", () => {
  it("spento se non c'è niente di salvato o se il valore non è un sì", () => {
    expect(loadCopyPreview()).toBe(false);
    for (const raw of ["1", '"true"', "{non è json"]) {
      localStorage.setItem("printdesk.copyPreview", raw);
      expect(loadCopyPreview(), raw).toBe(false);
    }
  });

  it("acceso e spento si ricordano", () => {
    saveCopyPreview(true);
    expect(loadCopyPreview()).toBe(true);
    saveCopyPreview(false);
    expect(loadCopyPreview()).toBe(false);
  });
});

describe("Tieni le stampe per… (printdesk.keepPrints)", () => {
  it("keepPrints-valori-non-validi: assente, testo, 0, 45 o JSON rotto valgono «Sempre» (null)", () => {
    expect(loadKeepPrints()).toBeNull();
    for (const raw of ["", "trenta", "sempre", "0", "45", "-30", "30.5", "{non è json", "[30]", '{"days":30}', "null", "true"]) {
      localStorage.setItem("printdesk.keepPrints", raw);
      expect(loadKeepPrints(), JSON.stringify(raw)).toBeNull();
    }
  });

  it("keepPrints-valori-non-validi: 30 e 90 salvati si rileggono così", () => {
    localStorage.setItem("printdesk.keepPrints", "30");
    expect(loadKeepPrints()).toBe(30);
    localStorage.setItem("printdesk.keepPrints", "90");
    expect(loadKeepPrints()).toBe(90);
    saveKeepPrints(30);
    expect(localStorage.getItem("printdesk.keepPrints")).toBe("30");
    expect(loadKeepPrints()).toBe(30);
    saveKeepPrints(90);
    expect(loadKeepPrints()).toBe(90);
  });
});
