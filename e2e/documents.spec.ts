// Documenti (T1): miniature di scan_preview, gruppi per giorno, ricerca per
// nome, filtri con il loro conteggio e il pannello della scansione scelta.
// Tutto all'ora fissa SCAN_NOW (martedì 15 dicembre 2026, 10.12), con le 24
// scansioni dello scenario "documenti" (src/e2e/scenarios/archive.ts).
import type { Locator, Page } from "@playwright/test";
import { ARCHIVE_24 } from "../src/e2e/scenarios";
import {
  backend,
  docCard,
  docCards,
  docPanel,
  editorTitle,
  expect,
  expectNoLayoutShift,
  goTo,
  openApp,
  openSection,
  restartLayoutWatch,
  SCAN_NOW,
  scanPanelTitle,
  test,
  zoneWord,
} from "./fixtures";

const GROUPS = {
  Oggi: ["Scansione 2026-12-15 09.40", "Bolletta luce", "Modulo iscrizione"],
  Ieri: ["Ricetta nonna", "Bolletta gas", "Scontrino farmacia", "Disegno di Marta"],
  // Da 2 a 6 giorni fa: il 9 dicembre alle 00.05 è ancora qui
  "Questa settimana": [
    "Verbale condominio",
    "Pagella primo quadrimestre",
    "BOLLETTA acqua",
    "Biglietti treno",
    "Certificato medico",
    "Foto vacanze",
    "Garanzia lavatrice",
  ],
  // 7 giorni o più: l'8 dicembre alle 23.59 è già qui
  Prima: [
    "Ricevuta bonifico",
    "Libretto auto",
    "Dichiarazione redditi",
    "Tessera sanitaria",
    "Preventivo idraulico",
    "Bolletta telefono",
    "Contratto affitto",
    "Carta d'identità",
    "Lettera banca",
    "Atto di nascita",
  ],
};

const byName = (name: string) => ARCHIVE_24.find((e) => e.name === name)!;

/** La colonna della lista: titolo, ricerca, filtri e gruppi */
const listColumn = (page: Page) => page.getByRole("region", { name: "Elenco dei documenti" });
const search = (page: Page) => page.getByRole("searchbox", { name: "Cerca per nome" });
const chip = (page: Page, label: string) =>
  page.getByRole("group", { name: "Filtri" }).getByRole("button", { name: new RegExp(`^${label} \\d+$`) });

/** I gruppi nell'ordine della pagina, ognuno con i nomi delle sue schede */
async function shownGroups(page: Page): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  const headings = listColumn(page).getByRole("heading", { level: 3 });
  for (const label of await headings.allTextContents()) {
    const group = listColumn(page).getByRole("region", { name: label, exact: true });
    out[label] = await cardNames(group);
  }
  return out;
}
const cardNames = (scope: Locator) => scope.getByRole("listitem").locator("[data-selectable]").allTextContents();

/** Tutte le miniature arrivate e disegnate */
async function expectThumbnails(page: Page, n: number) {
  const imgs = listColumn(page).locator("img");
  await expect(imgs).toHaveCount(n);
  await expect.poll(() => imgs.evaluateAll((all: HTMLImageElement[]) => all.every((img) => img.complete && img.naturalWidth > 0))).toBe(true);
}

test("documenti-vuoti: archivio vuoto, Vai a Scansione apre l'editor in modalità scansione", async ({ page }) => {
  await openSection(page, "Documenti");
  const main = page.getByRole("main");
  await expect(main.getByText("Ancora nessun documento.")).toBeVisible();
  await expect(main).toContainText("Quello che scansioni con PrintDesk compare qui, dal più recente.");
  // Niente filtri, ricerca o pannello senza documenti
  await expect(page.getByRole("group", { name: "Filtri" })).toHaveCount(0);
  await expect(search(page)).toHaveCount(0);
  await expect(docPanel(page)).toHaveCount(0);
  await expect(docCards(page)).toHaveCount(0);
  await expectNoLayoutShift(page);

  await main.getByRole("button", { name: "Vai a Scansione" }).click();
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  await expect(scanPanelTitle(page)).toBeVisible();
});

test("documenti-molti: 24 scansioni nei gruppi per giorno, dalla più recente, con la miniatura di ognuna", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  await expect(docCards(page)).toHaveCount(24);
  expect(await shownGroups(page)).toEqual(GROUPS);
  await expectThumbnails(page, 24);
  // Ogni scheda ha chiesto la sua anteprima, con il suo id
  const asked = await page.evaluate(() =>
    window.__e2e.calls.filter((c) => c.cmd === "scan_preview").map((c) => (c.args as { id: string }).id),
  );
  expect(new Set(asked)).toEqual(new Set(ARCHIVE_24.map((e) => e.id)));
  // Cosa è, sotto il nome
  await expect(docCard(page, "Ricetta nonna")).toContainText("Scansione · 2 pagine");
  await expect(docCard(page, "Modulo iscrizione")).toContainText("Scansione · 1 pagina");
  await expectNoLayoutShift(page);
});

test("documenti-molti: una miniatura che non si legge lascia il foglio disegnato", async ({ page }) => {
  await page.clock.setFixedTime(SCAN_NOW);
  await openApp(page, { scenario: "documenti" });
  // Il finto backend c'è quando l'app ha letto la stampante: prima window.__e2e può mancare
  await expect(zoneWord(page)).toHaveText("Pronta");
  await page.evaluate((id) => window.__e2e.brokenPreviews.push(id), byName("Lettera banca").id);
  await goTo(page, "Documenti");
  await restartLayoutWatch(page);
  await expectThumbnails(page, 23);
  const card = docCard(page, "Lettera banca");
  await expect(card.locator("img")).toHaveCount(0);
  await expect(card).toContainText("Scansione · 1 pagina");
  await expectNoLayoutShift(page);
});

test("documenti-molti: filtri, pannello e una nuova visita riusano le miniature già lette", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  await expectThumbnails(page, 24);
  // Da qui si contano solo le richieste nuove (la Scrivania ha chiesto le sue)
  const clearCalls = () => page.evaluate(() => (window.__e2e.calls.length = 0));
  const asked = () => page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "scan_preview").length);
  await clearCalls();

  // Stampe smonta tutte le schede, Tutti le rimonta: niente richieste nuove
  await chip(page, "Stampe").click();
  await expect(listColumn(page).locator("img")).toHaveCount(0);
  await chip(page, "Tutti").click();
  await expectThumbnails(page, 24);
  // Il pannello usa la miniatura della scheda
  await docCard(page, "Ricetta nonna").click();
  await expect.poll(() => docPanel(page).locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  expect(await asked()).toBe(0);

  // Di nuovo in Documenti da un'altra pagina: l'editor in modalità scansione (lotto 4, T6)
  await goTo(page, "Scansione");
  await expect(scanPanelTitle(page)).toBeVisible();
  // Dall'editor, a finestra intera (T6), si torna prima alla Scrivania, che
  // chiede le miniature dei suoi recenti: da lì si contano solo quelle di Documenti
  await clearCalls();
  await goTo(page, "Scrivania");
  const recentImgs = page.getByRole("region", { name: "Recenti" }).locator("img");
  // Le richieste partono tutte insieme all'apertura: si aspetta che il conto resti fermo e le immagini siano arrivate
  let last = -1;
  await expect
    .poll(async () => {
      const n = await asked();
      const loaded = await recentImgs.evaluateAll((imgs) => imgs.length > 0 && imgs.every((i) => (i as HTMLImageElement).complete));
      const still = n === last;
      last = n;
      return n > 0 && still && loaded;
    })
    .toBe(true);
  await clearCalls();
  await goTo(page, "Documenti");
  await expectThumbnails(page, 24);
  expect(await asked()).toBe(0);
});

test("documenti-ricerca: Cerca per nome senza distinguere maiuscole e minuscole", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  await expect(docCards(page)).toHaveCount(24);

  await search(page).fill("BOLLETTA");
  expect(await shownGroups(page)).toEqual({
    Oggi: ["Bolletta luce"],
    Ieri: ["Bolletta gas"],
    "Questa settimana": ["BOLLETTA acqua"],
    Prima: ["Bolletta telefono"],
  });

  await search(page).fill("acqua");
  expect(await cardNames(listColumn(page))).toEqual(["BOLLETTA acqua"]);

  // Anche a metà parola
  await search(page).fill("ricett");
  expect(await cardNames(listColumn(page))).toEqual(["Ricetta nonna"]);

  await search(page).fill("passaporto");
  await expect(docCards(page)).toHaveCount(0);
  await expect(listColumn(page)).toContainText("Nessun documento con «passaporto» nel nome.");
  // I numeri dei filtri contano tutti i documenti, non la ricerca
  await expect(chip(page, "Tutti")).toHaveText("Tutti 24");

  await search(page).fill("");
  await expect(docCards(page)).toHaveCount(24);
});

test("documenti-filtri: Tutti, Scansioni, Stampe e Questa settimana con il loro conteggio", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  await expect(chip(page, "Tutti")).toHaveText("Tutti 24");
  await expect(chip(page, "Scansioni")).toHaveText("Scansioni 24");
  await expect(chip(page, "Stampe")).toHaveText("Stampe 0");
  // Gli ultimi 7 giorni, oggi e ieri compresi: 3 + 4 + 7
  await expect(chip(page, "Questa settimana")).toHaveText("Questa settimana 14");
  await expect(chip(page, "Tutti")).toHaveAttribute("aria-pressed", "true");

  await chip(page, "Questa settimana").click();
  await expect(chip(page, "Questa settimana")).toHaveAttribute("aria-pressed", "true");
  await expect(chip(page, "Tutti")).toHaveAttribute("aria-pressed", "false");
  await expect(docCards(page)).toHaveCount(14);
  expect(await shownGroups(page)).toEqual({ Oggi: GROUPS.Oggi, Ieri: GROUPS.Ieri, "Questa settimana": GROUPS["Questa settimana"] });

  // Filtro e ricerca insieme
  await search(page).fill("bolletta");
  expect(await cardNames(listColumn(page))).toEqual(["Bolletta luce", "Bolletta gas", "BOLLETTA acqua"]);
  await search(page).fill("");

  await chip(page, "Scansioni").click();
  await expect(chip(page, "Scansioni")).toHaveAttribute("aria-pressed", "true");
  await expect(docCards(page)).toHaveCount(24);

  await chip(page, "Stampe").click();
  await expect(docCards(page)).toHaveCount(0);

  await chip(page, "Tutti").click();
  await expect(docCards(page)).toHaveCount(24);
  expect(await shownGroups(page)).toEqual(GROUPS);
});

test("documenti-stampe-vuote: il filtro Stampe conta 0 e dice da quando arrivano", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  await expect(chip(page, "Stampe")).toHaveText("Stampe 0");
  await chip(page, "Stampe").click();
  await expect(chip(page, "Stampe")).toHaveAttribute("aria-pressed", "true");
  await expect(docCards(page)).toHaveCount(0);
  await expect(listColumn(page)).toContainText("Ancora nessuna stampa.");
  await expect(listColumn(page)).toContainText("Le stampe arrivano qui da quando si archiviano");
});

test("documenti-selezione: il pannello mostra la scansione scelta con Apri, Finder ed Elimina", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  const ricetta = byName("Ricetta nonna");
  const panel = docPanel(page);

  // Senza una scelta: l'invito, alla stessa larghezza del pannello pieno
  await expect(panel).toContainText("Scegli un documento");
  const before = { list: await listColumn(page).boundingBox(), panel: await panel.boundingBox() };

  await docCard(page, "Ricetta nonna").click();
  await expect(docCard(page, "Ricetta nonna")).toHaveAttribute("aria-pressed", "true");
  await expect(docCard(page, "Bolletta luce")).toHaveAttribute("aria-pressed", "false");
  await expect(panel.getByRole("heading", { name: "Ricetta nonna" })).toBeVisible();
  await expect(panel).toContainText("Scansione · ieri, 17:12");
  for (const text of ["Ricetta nonna (2 JPG)", "JPG, 2 immagini", "200 dpi", "In grigi", "1,4 MB"]) {
    await expect(panel).toContainText(text);
  }
  // La miniatura, anche qui da scan_preview
  await expect(panel.locator("img")).toHaveCount(1);
  await expect.poll(() => panel.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  expect({ list: await listColumn(page).boundingBox(), panel: await panel.boundingBox() }).toEqual(before);

  // Solo i comandi di una scansione: niente Ristampa né Cambia e stampa
  await expect(panel.getByRole("button")).toHaveText(["Apri", "", "", ""]);
  await expect(panel.getByRole("button", { name: /Ristampa/ })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: /Cambia e stampa/ })).toHaveCount(0);

  await panel.getByRole("button", { name: "Mostra nel Finder" }).click();
  await expect.poll(() => backend(page, "revealed")).toEqual([ricetta.id]);

  // Elimina: il primo clic chiede conferma, il secondo elimina
  await panel.getByRole("button", { name: "Elimina" }).click();
  await expect(panel).toContainText("Clicca di nuovo il cestino per eliminarla dal Mac.");
  expect(await backend(page, "deleted")).toEqual([]);
  await panel.getByRole("button", { name: "Conferma: elimina" }).click();
  await expect(docCard(page, "Ricetta nonna")).toHaveCount(0);
  expect(await backend(page, "deleted")).toEqual([ricetta.id]);
  await expect(panel).toContainText("Scegli un documento");
  await expect(chip(page, "Tutti")).toHaveText("Tutti 23");
  await expect(chip(page, "Questa settimana")).toHaveText("Questa settimana 13");

  // Apri porta la scansione nell'editor (T5), non nell'app predefinita
  await docCard(page, "Bolletta luce").click();
  await panel.getByRole("button", { name: "Apri" }).click();
  await expect(editorTitle(page, /^Bolletta luce(\.pdf)?$/)).toBeVisible();
  const read = await page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "read_document").map((c) => (c.args as { id?: unknown }).id));
  expect(read).toEqual([byName("Bolletta luce").id]);
  expect(await backend(page, "opened")).toEqual([]);
});

test("documenti-selezione: Elimina senza il secondo clic torna com'era dopo qualche secondo", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  await docCard(page, "Bolletta gas").click();
  const panel = docPanel(page);
  await panel.getByRole("button", { name: "Elimina" }).click();
  await expect(panel.getByRole("button", { name: "Conferma: elimina" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Elimina" })).toBeVisible({ timeout: 6_000 });
  await expect(panel).toContainText("Scansione · ieri, 11:30");
  expect(await backend(page, "deleted")).toEqual([]);
  await expect(docCards(page)).toHaveCount(24);
});
