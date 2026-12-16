import { describe as suite, expect, it } from "vitest";
import type { ArchiveEntry } from "../api";
import { daysAgo, dayGroup, filterCounts, groupByDay, matchesName, visibleDocuments } from "./documents";
import { isValidDocumentName } from "./documents";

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

  it("Oggi, Ieri, Questa settimana da 2 a 6 giorni, Prima da 7", () => {
    expect(dayGroup(at(15, 9), NOW)).toBe("oggi");
    expect(dayGroup(at(14, 9), NOW)).toBe("ieri");
    expect(dayGroup(at(13, 9), NOW)).toBe("settimana");
    // Il confine dei 7 giorni: il 9 dicembre (6 giorni) è ancora questa settimana, l'8 no
    expect(dayGroup(at(9, 0, 0), NOW)).toBe("settimana");
    expect(dayGroup(at(8, 23, 59), NOW)).toBe("prima");
    expect(dayGroup(new Date(2025, 11, 15).getTime(), NOW)).toBe("prima");
  });

  it("una data nel futuro (orologio del Mac spostato) conta come oggi", () => {
    expect(dayGroup(at(16, 9), NOW)).toBe("oggi");
  });

  it("attraversa il cambio dell'ora legale senza sbagliare il giorno", () => {
    // 29 marzo 2026: in Italia l'orologio va avanti di un'ora
    const now = new Date(2026, 2, 30, 10, 0).getTime();
    expect(daysAgo(new Date(2026, 2, 28, 23, 30).getTime(), now)).toBe(2);
    expect(daysAgo(new Date(2026, 2, 29, 0, 30).getTime(), now)).toBe(1);
  });

  it("raggruppa dalla più recente, senza i gruppi vuoti", () => {
    const a = entry("a", at(15, 8));
    const b = entry("b", at(15, 10));
    const c = entry("c", at(11));
    const d = entry("d", at(1));
    const groups = groupByDay([d, a, c, b], NOW);
    expect(groups.map((g) => g.label)).toEqual(["Oggi", "Questa settimana", "Prima"]);
    expect(groups[0].entries.map((e) => e.name)).toEqual(["b", "a"]);
    expect(groups[1].entries.map((e) => e.name)).toEqual(["c"]);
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

  it("i conteggi dei filtri: Questa settimana comprende oggi e ieri, fino a 6 giorni fa", () => {
    expect(filterCounts(all, NOW)).toEqual({ tutti: 6, scansioni: 6, stampe: 0, settimana: 4 });
  });

  it("filtro e ricerca insieme, dalla più recente", () => {
    expect(names(visibleDocuments(all, { filter: "tutti", query: "" }, NOW))).toEqual(names(all));
    expect(names(visibleDocuments(all, { filter: "tutti", query: "bollett" }, NOW))).toEqual([
      "Bolletta luce",
      "bolletta GAS",
      "Bollettino",
    ]);
    expect(names(visibleDocuments(all, { filter: "settimana", query: "bollett" }, NOW))).toEqual(["Bolletta luce", "bolletta GAS"]);
    expect(names(visibleDocuments(all, { filter: "settimana", query: "" }, NOW))).toEqual([
      "Bolletta luce",
      "bolletta GAS",
      "Ricetta nonna",
      "Contratto affitto",
    ]);
    expect(visibleDocuments(all, { filter: "stampe", query: "" }, NOW)).toEqual([]);
    expect(names(visibleDocuments(all, { filter: "scansioni", query: "pagella" }, NOW))).toEqual(["Pagella"]);
  });

  it("ordina anche un elenco arrivato in disordine", () => {
    const shuffled = [all[3], all[0], all[5], all[1]];
    expect(names(visibleDocuments(shuffled, { filter: "tutti", query: "" }, NOW))).toEqual([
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
