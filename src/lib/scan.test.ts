import { describe as suite, expect, it } from "vitest";
import type { ArchiveEntry, InputCaps, ScannerCapabilities } from "../api";
import {
  entryMeta,
  feederHint,
  fileLabel,
  fitSettings,
  formatBytes,
  formatWhen,
  incompleteScanNotice,
  noticeOf,
  pageEstimate,
  progressText,
  qualityOptions,
  scanErrorNotice,
  scanErrorText,
  scanModeDetail,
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

// Lotto 4, T5/AC11: nel pannello "Scansiona più pagine" le tre qualità hanno
// un nome (b5-scansione-multipagina.html); risoluzioni ed etichette in dpi
// restano quelle di oggi, per la schermata Scansione e le schede di Documenti
suite("qualità bozza documento foto", () => {
  it("la OfficeJet: Bozza 200, Documento 300, Foto 600, con le etichette in dpi", () => {
    expect(qualityOptions(platen)).toEqual([
      { dpi: 200, label: "200 dpi", name: "Bozza" },
      { dpi: 300, label: "300 dpi", name: "Documento" },
      { dpi: 600, label: "600 dpi", name: "Foto" },
    ]);
  });

  it("prima delle capacità: gli stessi nomi, nell'ordine", () => {
    expect(qualityOptions(null).map((o) => [o.dpi, o.label, o.name])).toEqual([
      [200, "200 dpi", "Bozza"],
      [300, "300 dpi", "Documento"],
      [600, "600 dpi", "Foto"],
    ]);
  });

  it("uno scanner con 150 dpi e senza 600: Bozza 150 e Documento 300", () => {
    expect(qualityOptions({ ...platen, resolutions: [150, 300] })).toEqual([
      { dpi: 150, label: "150 dpi", name: "Bozza" },
      { dpi: 300, label: "300 dpi", name: "Documento" },
    ]);
  });
});

// Lotto 4, T5/AC10: la stima della pagina in corso, dalla durata media delle
// pagine già arrivate e dal tempo trascorso dall'avvio di questa:
// percentuale min(95, floor(100 × trascorso / media)) e secondi
// max(1, ceil((media - trascorso) / 1000)); sulla prima pagina niente stima
suite("stima della pagina in corso", () => {
  it("due pagine da 19 secondi, 11,1 secondi trascorsi: 58% e 8 secondi (l'artboard 07)", () => {
    expect(pageEstimate([19_000, 19_000], 11_100)).toEqual({ percent: 58, seconds: 8 });
  });

  it("la media delle pagine di prima", () => {
    // Media 19 000, come sopra
    expect(pageEstimate([18_000, 20_000], 11_100)).toEqual({ percent: 58, seconds: 8 });
    // Media 10 000: a metà
    expect(pageEstimate([10_000], 5_000)).toEqual({ percent: 50, seconds: 5 });
    // Appena partita
    expect(pageEstimate([19_000], 0)).toEqual({ percent: 0, seconds: 19 });
  });

  it("arrotonda la percentuale per difetto e i secondi per eccesso", () => {
    // 100 × 3 333 / 10 000 = 33,33; 10 000 - 3 333 = 6 667 ms: 7 secondi
    expect(pageEstimate([10_000], 3_333)).toEqual({ percent: 33, seconds: 7 });
    // 10 000 - 8 999 = 1 001 ms: 2 secondi
    expect(pageEstimate([10_000], 8_999)).toEqual({ percent: 89, seconds: 2 });
  });

  it("oltre la media: ferma al 95% e a 1 secondo", () => {
    expect(pageEstimate([19_000, 19_000], 18_500)).toEqual({ percent: 95, seconds: 1 });
    expect(pageEstimate([19_000, 19_000], 19_000)).toEqual({ percent: 95, seconds: 1 });
    expect(pageEstimate([19_000, 19_000], 45_000)).toEqual({ percent: 95, seconds: 1 });
  });

  it("senza pagine di prima nessuna stima", () => {
    expect(pageEstimate([], 0)).toBeNull();
    expect(pageEstimate([], 11_100)).toBeNull();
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

// T17: gli errori della scansione stanno in una fascia, con i testi di sempre
suite("fascia della scansione", () => {
  const whole = (n: { title: string; join: string; text: string } | null) => n && n.title + n.join + n.text;

  it("la prima frase è il titolo, il resto il testo: insieme sono il messaggio di sempre", () => {
    expect(noticeOf("La stampante è occupata. Riprova tra qualche secondo.", "ambra")).toEqual({
      tone: "ambra",
      title: "La stampante è occupata",
      join: ". ",
      text: "Riprova tra qualche secondo.",
    });
    expect(noticeOf("Lo scanner non sa produrre immagini JPEG.", "rosso")).toMatchObject({ title: "Lo scanner non sa produrre immagini JPEG.", join: "", text: "" });
    for (const kind of ["unreachable", "busy", "printing", "maintenance", "feeder-empty", "storage", "archive"] as const) {
      const error = { kind, message: "disco pieno" };
      expect(whole(scanErrorNotice(error))).toBe(scanErrorText(error));
    }
  });

  it("ambra se basta aspettare o sistemare i fogli, rossa se è un guasto; fermata, niente", () => {
    const tone = (kind: Parameters<typeof scanErrorNotice>[0]["kind"]) => scanErrorNotice({ kind, message: "x" })?.tone;
    for (const kind of ["busy", "printing", "finishing", "maintenance", "scanning", "feeder-empty", "feeder"] as const) expect(tone(kind)).toBe("ambra");
    for (const kind of ["unreachable", "storage", "archive", "unsupported"] as const) expect(tone(kind)).toBe("rosso");
    expect(scanErrorNotice({ kind: "cancelled", message: "" })).toBeNull();
    // Solo se lo scanner non risponde ha senso cercarlo di nuovo
    expect(scanErrorNotice({ kind: "unreachable", message: "x" })?.search).toBe(true);
    expect(scanErrorNotice({ kind: "busy", message: "x" })?.search).toBeUndefined();
  });

  it("scansione incompleta: quante pagine sono arrivate e quale foglio si è inceppato", () => {
    expect(incompleteScanNotice(2, "un foglio si è inceppato nell'alimentatore")).toEqual({
      tone: "ambra",
      title: "Sono arrivate 2 pagine",
      join: ". ",
      text: "Il foglio 3 si è inceppato. Toglilo, rimetti i fogli che mancano e continua: le pagine si aggiungono in fondo.",
      resume: true,
    });
    const open = incompleteScanNotice(1, "lo sportello dell'alimentatore è aperto");
    expect(open.title).toBe("È arrivata 1 pagina");
    expect(open.text).toBe("Lo sportello dell'alimentatore è aperto. Rimetti i fogli che mancano e continua: le pagine si aggiungono in fondo.");
  });
});

suite("riga sotto il titolo in scansione", () => {
  it("da dove, le pagine arrivate e quella in corso", () => {
    expect(scanModeDetail("platen", 0, null)).toBe("Dal vetro");
    expect(scanModeDetail("platen", 0, 1)).toBe("Dal vetro, la 1ª in corso");
    expect(scanModeDetail("platen", 1, 2)).toBe("Dal vetro, 1 pagina pronta, la 2ª in corso");
    expect(scanModeDetail("platen", 1, null)).toBe("Dal vetro, 1 pagina");
    expect(scanModeDetail("feeder", 2, null)).toBe("Dall'alimentatore, 2 pagine");
  });
});
