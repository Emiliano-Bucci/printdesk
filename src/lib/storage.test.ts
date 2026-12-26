// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { DUPLEX_GUESS, loadCopyPreview, loadDuplex, loadPrinter, printerKey, saveCopyPreview, saveDuplex, type SavedPrinter } from "./storage";
import {
  addPrinter,
  forgetPrinter,
  loadCapabilities,
  loadKeepPrints,
  loadLastStatus,
  loadPrinters,
  loadScanner,
  migratePrinters,
  printerName,
  renamePrinter,
  saveCapabilities,
  saveKeepPrints,
  saveLastStatus,
  savePrinter,
  saveScanner,
} from "./storage";
import type { Capabilities, PrinterStatus, ScannerCapabilities } from "../api";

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

describe("più stampanti", () => {
  const status = (name: string) => ({ name, powerSave: null }) as PrinterStatus;
  const caps = { jpeg: true } as Capabilities;
  const scanner = (host: string) => ({ target: { host, port: 8080, path: "eSCL" }, caps: {} as ScannerCapabilities });

  it("stampanti: da una a più — quella di prima resta in uso, con quello che si sapeva di lei", () => {
    save("192.168.1.20", "urn:uuid:ABC");
    localStorage.setItem("printdesk.lastStatus", JSON.stringify(status("hp")));
    localStorage.setItem("printdesk.scanner", JSON.stringify(scanner("192.168.1.20")));
    localStorage.setItem("printdesk.capabilities", JSON.stringify({ key: "abc", caps }));
    migratePrinters();
    const hp = loadPrinter()!;
    expect(loadPrinters()).toEqual([hp]);
    expect(loadLastStatus("abc")?.name).toBe("hp");
    expect(loadScanner(hp)).toEqual(scanner("192.168.1.20"));
    expect(loadCapabilities("abc")).toEqual(caps);
    // Una volta sola: dopo, i dati vecchi non tornano sopra quelli nuovi
    saveLastStatus("abc", status("dopo"));
    localStorage.setItem("printdesk.lastStatus", JSON.stringify(status("vecchio")));
    migratePrinters();
    expect(loadLastStatus("abc")?.name).toBe("dopo");
  });

  it("stampanti: da una a più — senza stampante si parte da zero", () => {
    migratePrinters();
    expect(loadPrinters()).toEqual([]);
    expect(loadPrinter()).toBeNull();
  });

  it("stampanti: elenco — aggiungere, usare, rinominare e togliere", () => {
    savePrinter(printer("192.168.1.20", "a"));
    addPrinter(printer("192.168.1.30", "b"));
    expect(loadPrinters().map(printerKey)).toEqual(["a", "b"]);
    expect(loadPrinter()?.uuid).toBe("a");
    renamePrinter("a", "  Casa ");
    expect(printerName(loadPrinter()!)).toBe("Casa");
    expect(loadPrinters().map(printerName)).toEqual(["Casa", "OfficeJet"]);
    renamePrinter("a", " ");
    expect(printerName(loadPrinter()!)).toBe("OfficeJet");
    savePrinter(printer("192.168.1.30", "b"));
    expect(loadPrinter()?.uuid).toBe("b");
    forgetPrinter("a");
    expect(loadPrinter()?.uuid).toBe("b");
    forgetPrinter("b");
    expect(loadPrinter()).toBeNull();
    expect(loadPrinters()).toEqual([]);
  });

  it("stampanti: elenco — la stessa non entra due volte: cambia indirizzo e tiene il nome", () => {
    savePrinter(printer("192.168.1.20", "a"));
    renamePrinter("a", "Casa");
    savePrinter(printer("192.168.1.40", "urn:uuid:A"));
    expect(loadPrinters()).toHaveLength(1);
    expect(loadPrinter()).toMatchObject({ name: "Casa", uuid: "a", target: { host: "192.168.1.40" } });
  });

  it("stampanti: elenco — senza uuid, poi con: è la stessa, con quello che si sapeva", () => {
    savePrinter(printer("192.168.1.20"));
    saveDuplex(printer("192.168.1.20"), { reverse: true, upsideDown: false, checked: true });
    savePrinter(printer("192.168.1.20", "a"));
    expect(loadPrinters().map(printerKey)).toEqual(["a"]);
    expect(loadDuplex(loadPrinter()!).reverse).toBe(true);
    // Un altro modello allo stesso indirizzo è un'altra stampante
    addPrinter({ ...printer("192.168.1.50"), label: "Envy" });
    addPrinter({ ...printer("192.168.1.50", "c"), label: "Epson" });
    expect(loadPrinters().map(printerKey)).toEqual(["a", "192.168.1.50", "c"]);
  });

  it("stampanti: elenco — aggiunta di nuovo quella in uso, anche lei ha l'indirizzo e l'uuid di adesso", () => {
    savePrinter(printer("192.168.1.20"));
    addPrinter(printer("192.168.1.20", "a"));
    expect(loadPrinter()).toMatchObject({ uuid: "a" });
    addPrinter(printer("192.168.1.40", "a"));
    expect(loadPrinter()).toEqual(loadPrinters()[0]);
    expect(loadPrinter()?.target.host).toBe("192.168.1.40");
    // Ritrovata senza uuid, allo stesso indirizzo: resta lei, e lo tiene
    addPrinter(printer("192.168.1.40"));
    expect(loadPrinters().map(printerKey)).toEqual(["a"]);
  });

  it("stampanti: ricordi separati — e se ne vanno con lei", () => {
    const a = savePrinter(printer("192.168.1.20", "a"));
    const b = addPrinter(printer("192.168.1.30", "b"));
    for (const [p, name] of [[a, "uno"], [b, "due"]] as const) {
      saveLastStatus(printerKey(p), status(name));
      saveCapabilities(printerKey(p), caps);
      saveScanner(p, scanner(p.target.host));
    }
    expect([loadLastStatus("a")?.name, loadLastStatus("b")?.name]).toEqual(["uno", "due"]);
    forgetPrinter("a");
    expect([loadLastStatus("a"), loadCapabilities("a"), loadScanner(a)]).toEqual([null, null, null]);
    expect([loadLastStatus("b")?.name, loadCapabilities("b"), loadScanner(b)?.target.host]).toEqual(["due", caps, "192.168.1.30"]);
  });

  it("stampanti: dati rovinati — si tiene quello che si capisce", () => {
    savePrinter(printer("192.168.1.20", "a"));
    for (const raw of ["{non è json", "3", "null", '{"a":1}', '[null,3,{},{"target":{}},{"target":{"host":"fe80::1"}}]']) {
      localStorage.setItem("printdesk.printers", raw);
      expect(loadPrinters().map(printerKey), raw).toEqual(["a"]);
    }
    localStorage.setItem("printdesk.statuses", '["x"]');
    expect(loadLastStatus("0")).toBeNull();
    localStorage.setItem("printdesk.statuses", '{"a":3}');
    expect(loadLastStatus("a")).toBeNull();
    expect(loadLastStatus("constructor")).toBeNull();
  });
});
