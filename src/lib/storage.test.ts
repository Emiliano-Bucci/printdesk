// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { loadPrinter, type SavedPrinter } from "./storage";

const save = (host: string, uuid: string | null = null) =>
  localStorage.setItem("printdesk.printer", JSON.stringify({ target: { host }, label: "OfficeJet 3830", uuid }));

afterEach(() => localStorage.clear());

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
