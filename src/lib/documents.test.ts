import { describe as suite, expect, it } from "vitest";
import type { ArchiveEntry } from "../api";
import { daysAgo, dayLabel, filterCounts, groupByDay, matchesName, visibleDocuments } from "./documents";
import { isNameTaken, isValidDocumentName } from "./documents";
import { cardLine, composedRows, copiesOf, documentTitle, formatPrinted, isScan, printSettingsRows, scanRows, whenLine } from "./documents";
import { usageSize } from "./documents";
import { recentDetail, recentWhen } from "./documents";
import type { PrintRecord } from "./printRecord";

// Martedì 15 dicembre 2026, 10.12 in ora locale (come SCAN_NOW delle prove e2e)
const NOW = new Date(2026, 11, 15, 10, 12).getTime();
const at = (day: number, h = 12, m = 0) => new Date(2026, 11, day, h, m).getTime();

const entry = (name: string, createdAt: number): ArchiveEntry => ({
  id: `${createdAt}-${name}`,
  name,
  files: [`${name}.pdf`],
  format: "pdf",
  pages: 1,
  resolution: 300,
  color: "color",
  createdAt,
  bytes: 1000,
});

suite("giorni e gruppi", () => {
  it("conta i giorni di calendario, non le ventiquattro ore", () => {
    expect(daysAgo(at(15, 0, 1), NOW)).toBe(0);
    // Ieri sera alle 23.59: meno di ventiquattro ore fa, ma è ieri
    expect(daysAgo(at(14, 23, 59), NOW)).toBe(1);
    expect(daysAgo(at(14, 0, 0), NOW)).toBe(1);
    expect(daysAgo(at(13, 23, 59), NOW)).toBe(2);
  });

  it("Oggi, Ieri, poi il giorno con la data, con l'anno se non è quest'anno", () => {
    expect(dayLabel(at(15, 9), NOW)).toBe("Oggi");
    expect(dayLabel(at(14, 9), NOW)).toBe("Ieri");
    expect(dayLabel(at(13, 9), NOW)).toBe("Domenica 13 dicembre");
    expect(dayLabel(at(8, 23, 59), NOW)).toBe("Martedì 8 dicembre");
    expect(dayLabel(new Date(2025, 11, 15).getTime(), NOW)).toBe("Lunedì 15 dicembre 2025");
  });

  it("una data nel futuro (orologio del Mac spostato) conta come oggi", () => {
    expect(dayLabel(at(16, 9), NOW)).toBe("Oggi");
    expect(groupByDay([entry("a", at(16, 9)), entry("b", at(15, 9))], NOW).map((g) => g.label)).toEqual(["Oggi"]);
  });

  it("attraversa il cambio dell'ora legale senza sbagliare il giorno", () => {
    // 29 marzo 2026: in Italia l'orologio va avanti di un'ora
    const now = new Date(2026, 2, 30, 10, 0).getTime();
    expect(daysAgo(new Date(2026, 2, 28, 23, 30).getTime(), now)).toBe(2);
    expect(daysAgo(new Date(2026, 2, 29, 0, 30).getTime(), now)).toBe(1);
  });

  it("un gruppo per giorno, dal più recente, senza i giorni vuoti", () => {
    const a = entry("a", at(15, 8));
    const b = entry("b", at(15, 10));
    const c = entry("c", at(11));
    const c2 = entry("c2", at(11, 18));
    const d = entry("d", at(1));
    const groups = groupByDay([d, a, c, b, c2], NOW);
    expect(groups.map((g) => g.label)).toEqual(["Oggi", "Venerdì 11 dicembre", "Martedì 1 dicembre"]);
    expect(groups.map((g) => g.id)).toEqual(["2026-12-15", "2026-12-11", "2026-12-01"]);
    expect(groups[0].entries.map((e) => e.name)).toEqual(["b", "a"]);
    expect(groups[1].entries.map((e) => e.name)).toEqual(["c2", "c"]);
    expect(groups[2].entries.map((e) => e.name)).toEqual(["d"]);
  });

  it("niente documenti, niente gruppi", () => {
    expect(groupByDay([], NOW)).toEqual([]);
  });
});

suite("ricerca e filtri", () => {
  const all = [
    entry("Bolletta luce", at(15, 9)),
    entry("bolletta GAS", at(14, 9)),
    entry("Ricetta nonna", at(10, 9)),
    entry("Contratto affitto", at(9, 0, 0)),
    entry("Bollettino", at(8, 23, 59)),
    entry("Pagella", at(1, 9)),
  ];
  const names = (list: ArchiveEntry[]) => list.map((e) => e.name);

  it("cerca nel nome senza distinguere maiuscole e minuscole", () => {
    expect(matchesName(all[0], "BOLLETTA")).toBe(true);
    expect(matchesName(all[1], "Bolletta gas")).toBe(true);
    expect(matchesName(all[0], "letta lu")).toBe(true);
    expect(matchesName(all[2], "bolletta")).toBe(false);
    // Gli spazi ai lati non contano, il testo vuoto lascia tutto
    expect(matchesName(all[2], "  nonna ")).toBe(true);
    expect(matchesName(all[2], "   ")).toBe(true);
  });

  it("i conteggi dei filtri: Tutti, Scansioni e Stampe, senza Questa settimana", () => {
    expect(filterCounts(all)).toEqual({ tutti: 6, scansioni: 6, stampe: 0, fogli: 0 });
  });

  it("filtro e ricerca insieme, dalla più recente", () => {
    expect(names(visibleDocuments(all, { filter: "tutti", query: "" }))).toEqual(names(all));
    expect(names(visibleDocuments(all, { filter: "tutti", query: "bollett" }))).toEqual(["Bolletta luce", "bolletta GAS", "Bollettino"]);
    expect(visibleDocuments(all, { filter: "stampe", query: "" })).toEqual([]);
    expect(names(visibleDocuments(all, { filter: "scansioni", query: "pagella" }))).toEqual(["Pagella"]);
    expect(visibleDocuments(all, { filter: "scansioni", query: "fattura" })).toEqual([]);
  });

  it("un nome già usato da un altro documento, senza guardare le maiuscole", () => {
    expect(isNameTaken(all, all[0].id, "bolletta gas")).toBe(true);
    expect(isNameTaken(all, all[0].id, "  Ricetta nonna ")).toBe(true);
    // Il suo stesso nome non conta
    expect(isNameTaken(all, all[0].id, "Bolletta luce")).toBe(false);
    expect(isNameTaken(all, all[0].id, "Bolletta acqua")).toBe(false);
  });

  it("ordina anche un elenco arrivato in disordine", () => {
    const shuffled = [all[3], all[0], all[5], all[1]];
    expect(names(visibleDocuments(shuffled, { filter: "tutti", query: "" }))).toEqual([
      "Bolletta luce",
      "bolletta GAS",
      "Contratto affitto",
      "Pagella",
    ]);
  });
});

suite("nome di un documento (Rinomina)", () => {
  it("accetta un nome semplice, fino a 150 byte", () => {
    for (const name of ["Ricetta della nonna", "Bolletta luce – dicembre", "Comune", "CONSOLE", "COM0", "x".repeat(150), "è".repeat(75)]) {
      expect(isValidDocumentName(name), name).toBe(true);
    }
  });

  it("rifiuta vuoto, separatori, due punti, controllo, nascosti, fine con punto o spazio, riservati, oltre 150 byte", () => {
    const invalid = [
      "",
      "a/b",
      "a\\b",
      "Ore 10:12",
      "a\nb",
      "a\u0000b",
      "a\u0085b",
      ".nascosto",
      ".",
      "..",
      "fine.",
      "fine ",
      "CON",
      "nul",
      "Com1",
      "lpt9",
      "aux.txt",
      "CON .pdf",
      "x".repeat(151),
      // 76 caratteri, 152 byte: contano i byte
      "è".repeat(76),
      "📄".repeat(38),
    ];
    for (const name of invalid) expect(isValidDocumentName(name), JSON.stringify(name)).toBe(false);
  });
});

/** Una stampa come la salva archive/prints.rs: la copia in stampe/<id>/ */
const printEntry = (name: string, createdAt: number, extra: Partial<ArchiveEntry> = {}): ArchiveEntry => ({
  ...entry(name, createdAt),
  files: [`stampe/${createdAt}-1/${name}.pdf`],
  resolution: 0,
  kind: "print",
  copies: 1,
  ...extra,
});

suite("stampe nell'archivio", () => {
  const scans = [entry("Bolletta luce", at(15, 9)), { ...entry("Ricetta nonna", at(14, 9)), kind: "scan" as const }];
  const prints = [printEntry("relazione", at(15, 10, 40), { copies: 2 }), printEntry("foto-mare", at(3))];
  const docs = [...scans, ...prints];

  it("una voce senza kind è una scansione, kind print è una stampa", () => {
    expect(docs.map(isScan)).toEqual([true, true, false, false]);
  });

  it("i chip contano scansioni e stampe secondo kind, e il filtro Stampe mostra solo le stampe", () => {
    expect(filterCounts(docs)).toEqual({ tutti: 4, scansioni: 2, stampe: 2, fogli: 0 });
    expect(visibleDocuments(docs, { filter: "stampe", query: "" }).map((e) => e.name)).toEqual(["relazione", "foto-mare"]);
    expect(visibleDocuments(docs, { filter: "scansioni", query: "" }).map((e) => e.name)).toEqual(["Bolletta luce", "Ricetta nonna"]);
  });

  it("il nome di una stampa è il file copiato, e la ricerca lo trova anche con l'estensione", () => {
    expect(documentTitle(prints[0])).toBe("relazione.pdf");
    expect(documentTitle(scans[0])).toBe("Bolletta luce");
    expect(matchesName(prints[0], "relazione.PDF")).toBe(true);
    expect(matchesName(prints[0], "foto")).toBe(false);
  });

  it("le copie: quelle della stampa, almeno 1; una scansione ne ha 1", () => {
    expect(copiesOf(prints[0])).toBe(2);
    expect(copiesOf({ ...prints[1], copies: undefined })).toBe(1);
    expect(copiesOf({ ...scans[0], copies: 3 })).toBe(1);
  });

  it("quando è stata stampata: oggi, ieri, il giorno della settimana, poi la data", () => {
    expect(formatPrinted(at(15, 10, 40), NOW)).toBe("oggi alle 10.40");
    expect(formatPrinted(at(14, 9, 5), NOW)).toBe("ieri alle 9.05");
    expect(formatPrinted(at(10, 17, 30), NOW)).toBe("giovedì alle 17.30");
    expect(formatPrinted(at(2), NOW)).toBe("il 2 dicembre");
    expect(formatPrinted(at(8), NOW)).toBe("l'8 dicembre");
    expect(formatPrinted(new Date(2025, 10, 11).getTime(), NOW)).toBe("l'11 novembre 2025");
  });

  it("la riga sotto il nome nel pannello: Stampata o Scansionata, e quando", () => {
    expect(whenLine(prints[0], NOW)).toBe("Stampata oggi alle 10.40");
    expect(whenLine({ ...scans[0], createdAt: at(15, 9, 12) }, NOW)).toBe("Scansionata oggi alle 9.12");
    expect(whenLine({ ...scans[1], createdAt: at(14, 17, 5) }, NOW)).toBe("Scansionata ieri alle 17.05");
  });

  it("sotto una scheda: cosa è e quante pagine", () => {
    expect(cardLine({ ...prints[0], pages: 3 })).toBe("Stampa, 3 pagine");
    expect(cardLine(scans[0])).toBe("Scansione, 1 pagina");
  });

  it("i dati di una scansione: pagine, formato, qualità, colore e dimensione", () => {
    expect(scanRows({ ...scans[0], pages: 2, bytes: 842_000 })).toEqual([
      ["Pagine", "2"],
      ["Formato", "PDF"],
      ["Qualità", "300 dpi"],
      ["Colore", "A colori"],
      ["Dimensione", "842 KB"],
    ]);
    const jpegs = { ...scans[0], format: "jpeg" as const, files: ["a – 1.jpg", "a – 2.jpg"], color: "gray" as const, resolution: 200 };
    expect(scanRows(jpegs)).toContainEqual(["Formato", "JPG, 2 immagini"]);
    expect(scanRows(jpegs)).toContainEqual(["Colore", "In grigi"]);
  });
});

suite("impostazioni usate da una stampa", () => {
  const record: PrintRecord = {
    version: 1,
    settings: { media: "iso_a4_210x297mm", mediaType: "stationery", quality: "normal", color: true, copies: 2, borderless: false, duplex: true },
    pages: 3,
    order: [1, 2],
    fit: "fit",
    turns: {},
    duplex: { reverse: false, upsideDown: false },
  };

  it("copie, pagine, colore, carta, margini e fronte e retro", () => {
    expect(printSettingsRows(record)).toEqual([
      ["Copie", "2"],
      ["Pagine", "1-2 di 3"],
      ["Colore", "A colori"],
      ["Carta", "A4, comune"],
      ["Margini", "Normali"],
      ["Fronte e retro", "Sì, in due giri"],
    ]);
    expect(printSettingsRows({ ...record, settings: { ...record.settings, borderless: true } })).toContainEqual(["Margini", "Senza bordi"]);
  });

  it("tutte le pagine, bianco e nero, carta fotografica, altri formati e tipi con un nome generico", () => {
    const photo = { ...record.settings, media: "om_small-photo_100x150mm", mediaType: "photographic-glossy", quality: "high" as const, color: false, copies: 1 };
    expect(printSettingsRows({ ...record, settings: photo, order: [1, 2, 3] })).toEqual([
      ["Copie", "1"],
      ["Pagine", "Tutte e 3"],
      ["Colore", "In bianco e nero"],
      ["Carta", "Foto 10 × 15 cm, fotografica lucida"],
      ["Margini", "Normali"],
      ["Fronte e retro", "Sì, in due giri"],
    ]);
    const other = { ...record.settings, media: "na_executive_7.25x10.5in", mediaType: "com.hp.advanced-photo", duplex: false };
    expect(printSettingsRows({ settings: other })).toEqual([
      ["Copie", "2"],
      ["Colore", "A colori"],
      ["Carta", "Executive, advanced photo"],
      ["Margini", "Normali"],
      ["Fronte e retro", "No"],
    ]);
  });

  it("con una pagina sola il fronte e retro non conta", () => {
    const rows = printSettingsRows({ ...record, pages: 1, order: [1] });
    expect(rows).toContainEqual(["Pagine", "1 di 1"]);
    expect(rows).toContainEqual(["Fronte e retro", "No"]);
  });

  it("senza impostazioni (non JSON, campi sbagliati) non ci sono righe", () => {
    expect(printSettingsRows(null)).toBeNull();
    expect(printSettingsRows({})).toBeNull();
    expect(printSettingsRows({ pages: 3, order: [1] })).toBeNull();
  });
});

suite("lo spazio delle copie delle stampe", () => {
  const MB = 1_048_576;

  it("testo-dello-spazio: nessuna copia, sotto 1 MB, poi i MB interi arrotondati con il punto delle migliaia", () => {
    expect(usageSize(0)).toBe("0 MB");
    expect(usageSize(1)).toBe("meno di 1 MB");
    expect(usageSize(1_048_575)).toBe("meno di 1 MB");
    expect(usageSize(1_048_576)).toBe("1 MB");
    // 1,5 MB: si arrotonda all'intero più vicino
    expect(usageSize(1_572_864)).toBe("2 MB");
    expect(usageSize(1_572_863)).toBe("1 MB");
    expect(usageSize(3 * MB)).toBe("3 MB");
    expect(usageSize(999 * MB)).toBe("999 MB");
    // Il punto ogni tre cifre anche con 4 cifre (Intl it-IT non lo mette)
    expect(usageSize(1_293_942_784)).toBe("1.234 MB");
    expect(usageSize(1000 * MB)).toBe("1.000 MB");
    expect(usageSize(1_234_567 * MB)).toBe("1.234.567 MB");
  });
});

suite("un foglio composto", () => {
  const composed: ArchiveEntry = { ...entry("Inviti", at(15, 10, 40)), files: ["composizioni/1-1/composizione.json"], kind: "composition", pages: 2 };

  it("ha il suo filtro, e non è né una scansione né una stampa", () => {
    const docs = [composed, entry("Bolletta", at(14, 9)), printEntry("relazione", at(14, 10))];
    expect(filterCounts(docs)).toEqual({ tutti: 3, scansioni: 1, stampe: 1, fogli: 1 });
    expect(visibleDocuments(docs, { filter: "fogli", query: "" })).toEqual([composed]);
  });

  it("si dice con il suo nome, quanti fogli ha e quando si è modificato", () => {
    expect(documentTitle(composed)).toBe("Inviti");
    expect(cardLine(composed)).toBe("2 fogli composti");
    expect(recentDetail({ ...composed, pages: 1 })).toBe("1 foglio composto");
    expect(whenLine(composed, NOW)).toBe("Modificato oggi alle 10.40");
    expect(composedRows({ ...composed, bytes: 0 })[0]).toEqual(["Fogli", "2"]);
  });
});

suite("le due righe di un recente della Scrivania", () => {
  it("dettaglio: pagine e copie di una stampa, pagine e formato di una scansione", () => {
    expect(recentDetail({ ...printEntry("relazione", at(15, 10, 40), { copies: 2 }), pages: 3 })).toBe("3 pagine, 2 copie");
    expect(recentDetail(printEntry("modulo", at(14, 15)))).toBe("1 pagina");
    expect(recentDetail({ ...entry("Bolletta luce", at(15, 9)), pages: 2 })).toBe("2 pagine, PDF");
    expect(recentDetail({ ...entry("Ricetta nonna", at(14, 9)), format: "jpeg" })).toBe("1 pagina, JPG");
  });

  it("quando: oggi con l'ora, ieri, il giorno della settimana, poi giorno e mese corto", () => {
    expect(recentWhen(at(15, 10, 40), NOW)).toBe("oggi alle 10.40");
    expect(recentWhen(at(15, 9, 5), NOW)).toBe("oggi alle 09.05");
    expect(recentWhen(at(14, 23, 59), NOW)).toBe("ieri");
    expect(recentWhen(at(13, 9), NOW)).toBe("domenica");
    expect(recentWhen(new Date(2026, 10, 12, 9, 12).getTime(), NOW)).toBe("12 nov");
    expect(recentWhen(new Date(2025, 10, 12, 9, 12).getTime(), NOW)).toBe("12 nov 2025");
  });
});
