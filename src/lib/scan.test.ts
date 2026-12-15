import { describe as suite, expect, it } from "vitest";
import type { ArchiveEntry, InputCaps, ScannerCapabilities } from "../api";
import {
  entryMeta,
  feederHint,
  fileLabel,
  fitSettings,
  formatBytes,
  formatWhen,
  progressText,
  qualityOptions,
  scanErrorText,
  scanName,
  withCause,
} from "./scan";

// Capacità lette dalla HP OfficeJet 3833 vera (fixture officejet3830-capabilities.xml)
const platen: InputCaps = {
  colorModes: ["Grayscale8", "RGB24"],
  resolutions: [75, 100, 200, 300, 600, 1200],
};
const officejet: ScannerCapabilities = {
  platen,
  adf: { ...platen, resolutions: [75, 100, 200, 300, 600] },
};

const entry: ArchiveEntry = {
  id: "a1",
  name: "Scansione 2026-12-15 10.12",
  files: ["Scansione 2026-12-15 10.12.pdf"],
  format: "pdf",
  pages: 2,
  resolution: 300,
  color: "color",
  createdAt: 0,
  bytes: 840_000,
};

suite("qualità", () => {
  it("la OfficeJet non ha 150 dpi: la bassa diventa 200", () => {
    expect(qualityOptions(platen).map((o) => o.label)).toEqual(["200 dpi", "300 dpi", "600 dpi"]);
  });

  it("prima delle capacità: 200, 300 e 600, come la OfficeJet", () => {
    expect(qualityOptions(null).map((o) => o.dpi)).toEqual([200, 300, 600]);
  });

  it("solo quelle che lo scanner ha", () => {
    expect(qualityOptions({ ...platen, resolutions: [150, 300] }).map((o) => o.dpi)).toEqual([150, 300]);
  });
});

suite("impostazioni", () => {
  it("150 dpi salvati da un altro scanner diventano 300", () => {
    const fitted = fitSettings({ source: "platen", resolution: 150, color: "color" }, officejet);
    expect(fitted.resolution).toBe(300);
  });

  it("senza alimentatore si torna al vetro", () => {
    const fitted = fitSettings({ source: "feeder", resolution: 300, color: "gray" }, { ...officejet, adf: null });
    expect(fitted).toEqual({ source: "platen", resolution: 300, color: "gray" });
  });

  it("colore non supportato: grigi", () => {
    const grayOnly = { ...officejet, platen: { ...platen, colorModes: ["Grayscale8"] } };
    expect(fitSettings({ source: "platen", resolution: 300, color: "color" }, grayOnly).color).toBe("gray");
  });
});

suite("nomi e date", () => {
  it("nome del file ordinabile e senza due punti", () => {
    expect(scanName(new Date(2026, 11, 5, 9, 7))).toBe("Scansione 2026-12-05 09.07");
  });

  it("oggi, ieri, giorno della settimana, data", () => {
    const now = new Date(2026, 11, 15, 12, 0).getTime(); // martedì
    expect(formatWhen(new Date(2026, 11, 15, 10, 12).getTime(), now)).toBe("oggi, 10:12");
    expect(formatWhen(new Date(2026, 11, 14, 17, 30).getTime(), now)).toBe("ieri, 17:30");
    expect(formatWhen(new Date(2026, 11, 11, 11, 12).getTime(), now)).toBe("ven, 11:12");
    expect(formatWhen(new Date(2026, 10, 12, 8, 0).getTime(), now)).toBe("12 nov");
    expect(formatWhen(new Date(2025, 10, 12, 8, 0).getTime(), now)).toBe("12 nov 2025");
  });

  it("dimensioni", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(15_015)).toBe("15 KB");
    expect(formatBytes(2_450_000)).toBe("2,5 MB");
  });

  it("riga dell'archivio", () => {
    expect(fileLabel(entry)).toBe("Scansione 2026-12-15 10.12.pdf");
    expect(entryMeta(entry)).toBe("PDF · 2 pagine · 300 dpi · a colori · 840 KB");
    const jpegs = { ...entry, format: "jpeg" as const, files: ["a – 1.jpg", "a – 2.jpg"], color: "gray" as const };
    expect(fileLabel(jpegs)).toBe("Scansione 2026-12-15 10.12 (2 JPG)");
    expect(entryMeta(jpegs)).toContain("JPG · 2 pagine · 300 dpi · in grigi");
  });
});

suite("messaggi", () => {
  it("avanzamento", () => {
    expect(progressText({ step: "starting" })).toBe("Preparo lo scanner…");
    expect(progressText({ step: "scanning", page: 1 })).toBe("Scansiono…");
    expect(progressText({ step: "scanning", page: 3 })).toBe("Scansiono la pagina 3…");
    expect(progressText({ step: "saving", format: "pdf" })).toBe("Salvo il PDF…");
  });

  it("errori", () => {
    expect(scanErrorText({ kind: "cancelled", message: "scansione annullata" })).toBeNull();
    expect(scanErrorText({ kind: "feeder-empty", message: "" })).toContain("faccia in su");
    expect(scanErrorText({ kind: "printing", message: "c'è una stampa in corso" })).toBe(
      "La stampante sta stampando: la scansione può partire quando ha finito.",
    );
    expect(scanErrorText({ kind: "finishing", message: "sta ancora finendo l'ultima pagina" })).toBe(
      "La stampante sta ancora finendo l'ultima pagina: riprova tra poco.",
    );
    expect(scanErrorText({ kind: "scanning", message: "c'è una scansione in corso" })).toBe(
      "C'è già una scansione in corso: aspetta che finisca.",
    );
    expect(scanErrorText({ kind: "feeder", message: "foglio inceppato nell'alimentatore" })).toBe(
      "Foglio inceppato nell'alimentatore. Controlla i fogli e riprova.",
    );
    expect(scanErrorText({ kind: "unsupported", message: "Lo scanner non sa produrre immagini JPEG." })).toBe(
      "Lo scanner non sa produrre immagini JPEG.",
    );
  });

  it("stato dell'alimentatore", () => {
    expect(feederHint("empty")).toContain("vuoto");
    expect(feederHint("loaded")).toContain("pronti");
    expect(feederHint("mispick")).toBe("Il foglio non è stato preso: rimettilo e riprova.");
    expect(feederHint("multipick")).toBe("Ha preso più fogli insieme: sistemali e riprova.");
    // Stato sconosciuto o non letto: il consiglio di sempre
    expect(feederHint("other")).toBe(feederHint(null));
    expect(feederHint(null)).toContain("faccia in su");
  });

  it("pagine non salvate sul disco", () => {
    expect(scanErrorText({ kind: "storage", message: "impossibile conservare la pagina: disco pieno" })).toBe(
      "Impossibile conservare la pagina: disco pieno. Controlla lo spazio sul Mac.",
    );
  });

  it("file salvato ma fuori elenco: niente \"non salvata\"", () => {
    const text = scanErrorText({ kind: "not-indexed", message: "l'elenco non si è aggiornato (permesso negato)" });
    expect(text).toBe("Salvata, ma l'Archivio non si è aggiornato: riaprilo.");
    expect(text).not.toContain("non salvata");
  });

  it("archivio e alimentatore: frase corta, un solo punto", () => {
    expect(scanErrorText({ kind: "archive", message: "archivio: permesso negato." })).toBe(
      "Scansione non salvata: archivio: permesso negato.",
    );
    expect(scanErrorText({ kind: "feeder", message: "foglio inceppato nell'alimentatore." })).toBe(
      "Foglio inceppato nell'alimentatore. Controlla i fogli e riprova.",
    );
  });
});

suite("withCause", () => {
  it("aggiunge il punto una volta sola", () => {
    expect(withCause("Non trovo lo scanner", "tempo scaduto")).toBe("Non trovo lo scanner: tempo scaduto.");
    expect(withCause("Non trovo lo scanner", "Lo scanner non risponde. ")).toBe("Non trovo lo scanner: Lo scanner non risponde.");
  });
});
