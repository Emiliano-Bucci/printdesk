import { describe as suite, expect, it } from "vitest";
import type { PrinterDetails } from "../api";
import {
  cartridgeNumber,
  commandOffered,
  durationText,
  maintenanceErrorText,
  networkText,
  pagesText,
  powerText,
  readText,
} from "./details";

const none: PrinterDetails = {
  cartridges: { state: "unavailable" },
  pages: { state: "unavailable" },
  network: { state: "unavailable" },
  firmware: { state: "unavailable" },
  power: { state: "unavailable" },
  commands: { state: "unavailable" },
};

suite("le parole dei dettagli", () => {
  it("pagine con il punto delle migliaia", () => {
    expect(pagesText(1284)).toBe("1.284 in tutto");
    expect(pagesText(7)).toBe("7 in tutto");
    expect(pagesText(1234567)).toBe("1.234.567 in tutto");
  });

  it("durate in minuti e ore", () => {
    expect(durationText(15)).toBe("15 min");
    expect(durationText(60)).toBe("1 ora");
    expect(durationText(90)).toBe("1 ora e 30 min");
    expect(durationText(120)).toBe("2 ore");
  });

  it("stand-by e spegnimento come nella proposta, e con quello che c'è", () => {
    const after = (minutes: number) => ({ kind: "after" as const, minutes });
    expect(powerText({ sleep: after(15), off: after(120) })).toBe("Dopo 15 min · spegni dopo 2 ore");
    expect(powerText({ sleep: after(5), off: { kind: "never" } })).toBe("Dopo 5 min · non si spegne da sola");
    expect(powerText({ sleep: null, off: after(240) })).toBe("Spegni dopo 4 ore");
    expect(powerText({ sleep: { kind: "never" }, off: null })).toBe("Mai in stand-by");
    expect(powerText({ sleep: null, off: null })).toBeNull();
  });

  it("la rete per nome, se c'è", () => {
    expect(networkText({ kind: "wifi", ssid: "Wi-Fi di casa" })).toBe("Wi-Fi di casa");
    expect(networkText({ kind: "wifi", ssid: null })).toBe("Wi-Fi");
    expect(networkText({ kind: "ethernet", ssid: null })).toBe("Cavo di rete");
    expect(networkText({ kind: null, ssid: null })).toBeNull();
  });

  it("«non disponibile» solo quando la stampante non lo dice", () => {
    expect(readText({ state: "ok", value: 3 }, pagesText)).toBe("3 in tutto");
    expect(readText({ state: "unavailable" }, pagesText)).toBe("non disponibile");
    expect(readText({ state: "failed" }, pagesText)).toBeNull();
    expect(readText(undefined, pagesText)).toBeNull();
  });
});

suite("cartucce e comandi dai dettagli", () => {
  it("il numero della cartuccia, per tipo", () => {
    const d: PrinterDetails = {
      ...none,
      cartridges: { state: "ok", value: [{ kind: "black", number: "302XL" }, { kind: "color", number: null }] },
    };
    expect(cartridgeNumber(d, "black")).toBe("302XL");
    expect(cartridgeNumber(d, "color")).toBeNull();
    expect(cartridgeNumber(null, "black")).toBeNull();
  });

  it("un comando si prova finché la stampante non dice che non lo fa", () => {
    expect(commandOffered(null, "clean")).toBe(true);
    expect(commandOffered({ ...none, commands: { state: "failed" } }, "clean")).toBe(true);
    expect(commandOffered({ ...none, commands: { state: "ok", value: ["test-page"] } }, "clean")).toBe(false);
    expect(commandOffered({ ...none, commands: { state: "ok", value: ["clean"] } }, "clean")).toBe(true);
    expect(commandOffered(none, "clean")).toBe(false);
  });
});

suite("perché un comando non è partito", () => {
  const clean = { noun: "la pulizia delle testine", feminine: true };
  const align = { noun: "l'allineamento delle cartucce", feminine: false };

  it("concorda con il comando", () => {
    expect(maintenanceErrorText(clean, { kind: "unreachable", message: "x" })).toBe(
      "La stampante non risponde: la pulizia delle testine non è partita.",
    );
    expect(maintenanceErrorText(align, { kind: "unreachable", message: "x" })).toBe(
      "La stampante non risponde: l'allineamento delle cartucce non è partito.",
    );
  });

  it("rifiutato, non offerto, senza risposta", () => {
    expect(maintenanceErrorText(clean, { kind: "refused", message: "x" })).toMatch(/^La stampante ha rifiutato la pulizia delle testine/);
    expect(maintenanceErrorText(clean, { kind: "unavailable", message: "x" })).toMatch(/pannello web/);
    expect(maintenanceErrorText(clean, { kind: "unsure", message: "x" })).toMatch(/potrebbe essere partita lo stesso/);
  });

  it("i conflitti con stampa e scansione parlano del comando, non delle parole di activity.rs", () => {
    // I messaggi veri di activity.rs: parlano dell'altro lavoro
    expect(maintenanceErrorText(clean, { kind: "scanning", message: "c'è una scansione in corso: la stampa può partire quando è finita" })).toBe(
      "C'è una scansione in corso: la pulizia delle testine si può fare quando è finita.",
    );
    expect(maintenanceErrorText(align, { kind: "printing", message: "c'è una stampa in corso: la scansione può partire quando è finita" })).toBe(
      "C'è una stampa in corso: l'allineamento delle cartucce si può fare quando è finita.",
    );
    expect(
      maintenanceErrorText(clean, { kind: "finishing", message: "la stampante sta ancora finendo l'ultima pagina: la scansione può partire tra poco" }),
    ).toBe("La stampante sta ancora finendo l'ultima pagina: riprova tra poco.");
    expect(maintenanceErrorText(clean, { kind: "maintenance", message: "x" })).toMatch(/^La stampante sta già facendo la manutenzione/);
  });
});
