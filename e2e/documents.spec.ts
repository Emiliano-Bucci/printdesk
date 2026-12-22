// Documenti (T1, contro-proposta T19): miniature di scan_preview, un gruppo
// per giorno, ricerca per nome, filtri con il loro conteggio e il pannello
// della scansione scelta. Tutto all'ora fissa SCAN_NOW (martedì 15 dicembre
// 2026, 10.12), con le 24 scansioni dello scenario "documenti"
// (src/e2e/scenarios/archive.ts).
import type { Locator, Page } from "@playwright/test";
import { ARCHIVE_24 } from "../src/e2e/scenarios";
import {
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

/** Un gruppo per giorno: Oggi, Ieri, poi il giorno con la data, anche per le più vecchie */
const GROUPS = {
  Oggi: ["Scansione 2026-12-15 09.40", "Bolletta luce", "Modulo iscrizione"],
  Ieri: ["Ricetta nonna", "Bolletta gas", "Scontrino farmacia", "Disegno di Marta"],
  "Domenica 13 dicembre": ["Verbale condominio"],
  "Sabato 12 dicembre": ["Pagella primo quadrimestre"],
  "Venerdì 11 dicembre": ["BOLLETTA acqua", "Biglietti treno"],
  "Giovedì 10 dicembre": ["Certificato medico"],
  // Il 9 dicembre alle 00.05 è ancora il 9
  "Mercoledì 9 dicembre": ["Foto vacanze", "Garanzia lavatrice"],
  // L'8 dicembre alle 23.59 è ancora l'8
  "Martedì 8 dicembre": ["Ricevuta bonifico"],
  "Sabato 5 dicembre": ["Libretto auto"],
  "Mercoledì 2 dicembre": ["Dichiarazione redditi"],
  "Sabato 28 novembre": ["Tessera sanitaria"],
  "Venerdì 20 novembre": ["Preventivo idraulico"],
  "Domenica 15 novembre": ["Bolletta telefono"],
  "Giovedì 12 novembre": ["Contratto affitto"],
  "Martedì 3 novembre": ["Carta d'identità"],
  "Martedì 20 ottobre": ["Lettera banca"],
  "Mercoledì 2 settembre": ["Atto di nascita"],
};

const byName = (name: string) => ARCHIVE_24.find((e) => e.name === name)!;

/** La colonna della lista: titolo, ricerca, filtri e gruppi */
const listColumn = (page: Page) => page.getByRole("region", { name: "Elenco dei documenti" });
const search = (page: Page) => page.getByRole("searchbox", { name: "Cerca per nome" });
/** Un filtro con il suo numero: «Tutti 24», con o senza spazio prima del numero */
const chip = (page: Page, label: string) =>
  page.getByRole("group", { name: "Filtri" }).getByRole("button", { name: new RegExp(`^${label}\\s*\\d+$`) });
const count = (label: string, n: number) => new RegExp(`^${label}\\s*${n}$`);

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

test("documenti-vuoti: archivio vuoto, Scansiona un foglio apre l'editor in modalità scansione", async ({ page }) => {
  await openSection(page, "Documenti");
  const main = page.getByRole("main");
  await expect(main.getByText("Qui finisce tutto quello che fai con PrintDesk", { exact: true })).toBeVisible();
  await expect(main).toContainText("Le scansioni restano finché non le elimini.");
  // Niente filtri, ricerca o pannello senza documenti
  await expect(page.getByRole("group", { name: "Filtri" })).toHaveCount(0);
  await expect(search(page)).toHaveCount(0);
  await expect(docPanel(page)).toHaveCount(0);
  await expect(docCards(page)).toHaveCount(0);
  await expectNoLayoutShift(page);

  await main.getByRole("button", { name: "Scansiona un foglio" }).click();
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  await expect(scanPanelTitle(page)).toBeVisible();
});

test("documenti-molti: 24 scansioni in un gruppo per giorno, dalla più recente, con la miniatura di ognuna", async ({ page }) => {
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
  await expect(docCard(page, "Ricetta nonna")).toContainText("Scansione, 2 pagine");
  await expect(docCard(page, "Modulo iscrizione")).toContainText("Scansione, 1 pagina");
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
  await expect(card).toContainText("Scansione, 1 pagina");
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
    "Venerdì 11 dicembre": ["BOLLETTA acqua"],
    "Domenica 15 novembre": ["Bolletta telefono"],
  });

  await search(page).fill("acqua");
  expect(await cardNames(listColumn(page))).toEqual(["BOLLETTA acqua"]);

  // Anche a metà parola
  await search(page).fill("ricett");
  expect(await cardNames(listColumn(page))).toEqual(["Ricetta nonna"]);

  // Con Tutti già scelto non c'è «Cerca in Tutti»
  await search(page).fill("passaporto");
  await expect(docCards(page)).toHaveCount(0);
  await expect(listColumn(page)).toContainText("Nessun documento con «passaporto» nel nome");
  await expect(listColumn(page).getByRole("button", { name: "Cerca in Tutti" })).toHaveCount(0);
  // I numeri dei filtri contano tutti i documenti, non la ricerca
  await expect(chip(page, "Tutti")).toHaveText(count("Tutti", 24));

  await search(page).fill("");
  await expect(docCards(page)).toHaveCount(24);
});

test("documenti-filtri: Tutti, Scansioni e Stampe con il loro conteggio, senza Questa settimana", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  await expect(page.getByRole("group", { name: "Filtri" }).getByRole("button")).toHaveCount(3);
  await expect(chip(page, "Tutti")).toHaveText(count("Tutti", 24));
  await expect(chip(page, "Scansioni")).toHaveText(count("Scansioni", 24));
  await expect(chip(page, "Stampe")).toHaveText(count("Stampe", 0));
  await expect(chip(page, "Tutti")).toHaveAttribute("aria-pressed", "true");

  await chip(page, "Scansioni").click();
  await expect(chip(page, "Scansioni")).toHaveAttribute("aria-pressed", "true");
  await expect(chip(page, "Tutti")).toHaveAttribute("aria-pressed", "false");
  await expect(docCards(page)).toHaveCount(24);

  // Filtro e ricerca insieme
  await search(page).fill("bolletta");
  expect(await cardNames(listColumn(page))).toEqual(["Bolletta luce", "Bolletta gas", "BOLLETTA acqua", "Bolletta telefono"]);
  await search(page).fill("");

  await chip(page, "Stampe").click();
  await expect(docCards(page)).toHaveCount(0);

  await chip(page, "Tutti").click();
  await expect(docCards(page)).toHaveCount(24);
  expect(await shownGroups(page)).toEqual(GROUPS);
});

test("documenti-stampe-vuote: il filtro Stampe conta 0 e lo dice", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  await expect(chip(page, "Stampe")).toHaveText(count("Stampe", 0));
  await chip(page, "Stampe").click();
  await expect(chip(page, "Stampe")).toHaveAttribute("aria-pressed", "true");
  await expect(docCards(page)).toHaveCount(0);
  await expect(listColumn(page)).toContainText("Ancora nessuna stampa.");
});

test("documenti-selezione: il pannello mostra la scansione scelta con i suoi dati, Apri e Stampa", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  const panel = docPanel(page);

  // Senza una scelta: l'invito, alla stessa larghezza del pannello pieno
  await expect(panel).toContainText("Scegli un documento");
  const before = { list: await listColumn(page).boundingBox(), panel: await panel.boundingBox() };

  await docCard(page, "Ricetta nonna").click();
  await expect(docCard(page, "Ricetta nonna")).toHaveAttribute("aria-pressed", "true");
  await expect(docCard(page, "Bolletta luce")).toHaveAttribute("aria-pressed", "false");
  await expect(panel.getByRole("heading", { name: "Ricetta nonna" })).toBeVisible();
  await expect(panel).toContainText("Scansionata ieri alle 17.12");
  for (const text of ["JPG, 2 immagini", "200 dpi", "In grigi", "1,4 MB"]) {
    await expect(panel).toContainText(text);
  }
  // La miniatura, anche qui da scan_preview
  await expect(panel.locator("img")).toHaveCount(1);
  await expect.poll(() => panel.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  expect({ list: await listColumn(page).boundingBox(), panel: await panel.boundingBox() }).toEqual(before);

  // Solo i comandi di una scansione: niente Ristampa né Cambia e stampa
  for (const name of ["Rinomina", "Apri", "Stampa", "Condividi", "Mostra nel Finder", "Elimina"]) {
    await expect(panel.getByRole("button", { name, exact: true }), name).toBeVisible();
  }
  await expect(panel.getByRole("button", { name: /Ristampa/ })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: /Cambia e stampa/ })).toHaveCount(0);

  // Apri porta la scansione nell'editor (T5), non nell'app predefinita
  await docCard(page, "Bolletta luce").click();
  await panel.getByRole("button", { name: "Apri", exact: true }).click();
  await expect(editorTitle(page, /^Bolletta luce(\.pdf)?$/)).toBeVisible();
  const read = await page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "read_document").map((c) => (c.args as { id?: unknown }).id));
  expect(read).toEqual([byName("Bolletta luce").id]);
  expect(await page.evaluate(() => window.__e2e.opened)).toEqual([]);
});

test("documenti-selezione: Stampa di una scansione la porta nell'editor", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  await docCard(page, "Bolletta gas").click();
  await docPanel(page).getByRole("button", { name: "Stampa", exact: true }).click();
  await expect(editorTitle(page, /^Bolletta gas(\.pdf)?$/)).toBeVisible();
  const read = await page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "read_document").map((c) => (c.args as { id?: unknown }).id));
  expect(read).toEqual([byName("Bolletta gas").id]);
});

test("documenti-selezione: Esc chiude la domanda sul Cestino senza toccare il documento", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  await docCard(page, "Bolletta gas").click();
  const panel = docPanel(page);
  await panel.getByRole("button", { name: "Elimina", exact: true }).click();
  const question = page.getByRole("alertdialog", { name: "Spostare nel Cestino?" });
  await expect(question).toBeVisible();
  await expect(question).toContainText("Bolletta gas va nel Cestino del Mac: la recuperi da lì finché non lo svuoti.");
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(panel.getByRole("heading", { name: "Bolletta gas" })).toBeVisible();
  await expect(docCards(page)).toHaveCount(24);
  expect(await page.evaluate(() => window.__e2e.trashed)).toEqual([]);
});

test("documenti-selezione: la domanda sul Cestino si chiude con il suo documento", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  const panel = docPanel(page);
  const question = page.getByRole("alertdialog", { name: "Spostare nel Cestino?" });
  const ask = () => panel.getByRole("button", { name: "Elimina", exact: true }).click();
  const gas = byName("Bolletta gas");

  // Scelto un altro documento la domanda si chiude, e tornando non si riapre
  await docCard(page, "Bolletta gas").click();
  await ask();
  await expect(question).toBeVisible();
  await docCard(page, "Ricetta nonna").click();
  await expect(question).toHaveCount(0);
  await docCard(page, "Bolletta gas").click();
  await expect(panel.getByRole("heading", { name: "Bolletta gas", exact: true })).toBeVisible();
  await expect(question).toHaveCount(0);

  // Sparito dal Finder (l'elenco si rilegge con «Tienile per»), poi tornato: niente domanda
  await ask();
  await expect(question).toBeVisible();
  const keep = page.getByRole("combobox", { name: "Tienile per" });
  await page.evaluate((id) => void window.__e2e.archive.splice(window.__e2e.archive.findIndex((e) => e.id === id), 1), gas.id);
  await keep.selectOption("90");
  await expect(docCard(page, "Bolletta gas")).toHaveCount(0);
  await expect(question).toHaveCount(0);
  await page.evaluate((entry) => void window.__e2e.archive.push(entry), gas);
  await keep.selectOption("30");
  await expect(docCard(page, "Bolletta gas")).toHaveCount(1);
  await expect(question).toHaveCount(0);
});

test("documenti-selezione: rinominato con la domanda sul Cestino aperta, vale il nome nuovo", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "documenti" });
  const panel = docPanel(page);
  const question = page.getByRole("alertdialog", { name: "Spostare nel Cestino?" });
  await docCard(page, "Bolletta gas").click();
  await panel.getByRole("button", { name: "Elimina", exact: true }).click();
  await panel.getByRole("button", { name: "Rinomina", exact: true }).click();
  await panel.getByRole("textbox", { name: "Nome", exact: true }).fill("Bolletta del gas");
  await page.keyboard.press("Enter");
  await expect(panel.getByRole("heading", { name: "Bolletta del gas", exact: true })).toBeVisible();
  await expect(question).toContainText("Bolletta del gas va nel Cestino del Mac");
  await question.getByRole("button", { name: "Sposta nel Cestino" }).click();
  await expect(question).toHaveCount(0);
  await expect(page.getByText("Bolletta del gas è nel Cestino", { exact: true })).toBeVisible();
});
