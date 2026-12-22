import { describe as suite, expect, it } from "vitest";
import type { PrinterDetails } from "../api";
import {
  cartridgeNumber,
  commandOffered,
  durationText,
  maintenanceErrorText,
  maintenanceTone,
  networkText,
  thousandsText,
  powerText,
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
  it("il punto delle migliaia", () => {
    expect(thousandsText(1284)).toBe("1.284");
    expect(thousandsText(7)).toBe("7");
    expect(thousandsText(1234567)).toBe("1.234.567");
  });

  it("durate in minuti e ore", () => {
    expect(durationText(1)).toBe("1 minuto");
    expect(durationText(15)).toBe("15 minuti");
    expect(durationText(60)).toBe("1 ora");
    expect(durationText(90)).toBe("1 ora e 30 minuti");
    expect(durationText(120)).toBe("2 ore");
  });

  it("stand-by e spegnimento come nella tavola, e con quello che c'è", () => {
    const after = (minutes: number) => ({ kind: "after" as const, minutes });
    expect(powerText({ sleep: after(15), off: after(120) })).toBe("Va a riposo dopo 15 minuti, si spegne dopo 2 ore");
    expect(powerText({ sleep: after(5), off: { kind: "never" } })).toBe("Va a riposo dopo 5 minuti, non si spegne da sola");
    expect(powerText({ sleep: null, off: after(240) })).toBe("Si spegne dopo 4 ore");
    expect(powerText({ sleep: { kind: "never" }, off: null })).toBe("Non va mai a riposo");
    expect(powerText({ sleep: null, off: null })).toBeNull();
  });

  it("la rete per nome, se c'è", () => {
    expect(networkText({ kind: "wifi", ssid: "Wi-Fi di casa" })).toBe("Wi-Fi di casa");
    expect(networkText({ kind: "wifi", ssid: null })).toBe("Wi-Fi");
    expect(networkText({ kind: "ethernet", ssid: null })).toBe("Cavo di rete");
    expect(networkText({ kind: null, ssid: null })).toBeNull();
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

suite("il tono dell'esito della manutenzione", () => {
  const error = (kind: "busy" | "unsure" | "finishing" | "printing" | "scanning" | "maintenance" | "refused" | "unavailable" | "unreachable") => ({ kind, message: "" });

  it("ambra: stampante occupata, e senza risposta anche a tempo passato", () => {
    expect(maintenanceTone({ phase: "failed", error: error("busy") })).toBe("amber");
    expect(maintenanceTone({ phase: "unsure", error: error("unsure") })).toBe("amber");
    expect(maintenanceTone({ phase: "done", error: error("unsure") })).toBe("amber");
  });

  it("ambra: la stampante sta finendo l'ultima pagina, si riprova tra poco", () => {
    expect(maintenanceTone({ phase: "failed", error: error("finishing") })).toBe("amber");
  });

  it.each(["printing", "scanning", "maintenance"] as const)("ambra: la stampante sta facendo altro (%s)", (kind) => {
    expect(maintenanceTone({ phase: "failed", error: error(kind) })).toBe("amber");
  });

  it("rosso: gli errori veri", () => {
    for (const kind of ["refused", "unavailable", "unreachable"] as const) {
      expect(maintenanceTone({ phase: "failed", error: error(kind) }), kind).toBe("red");
    }
  });

  it("neutro: in corso o finito senza errori", () => {
    expect(maintenanceTone({ phase: "running" })).toBe("neutral");
    expect(maintenanceTone({ phase: "done" })).toBe("neutral");
  });
});
