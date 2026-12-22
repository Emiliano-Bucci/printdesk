// Archivio: la pagina Documenti con le schede delle scansioni salvate e il
// pannello della scansione scelta (Apri, Mostra nel Finder ed Elimina, che
// chiede prima di spostarla nel Cestino e lascia 6 secondi per Annulla, T19).
// La schermata Scansione non c'è più (lotto 4, T6): Scansiona un foglio e il
// riquadro Scansiona aprono l'editor in modalità scansione.
import type { Page } from "@playwright/test";
import { ARCHIVE } from "../src/e2e/scenarios";
import {
  backend,
  docCard,
  docCards,
  docPanel,
  editorTitle,
  expect,
  expectBackendHealthy,
  expectNoLayoutShift,
  goTo,
  openApp,
  openSection,
  restartLayoutWatch,
  SCAN_NOW,
  scanButton,
  scanPanelTitle,
  test,
  zoneWord,
} from "./fixtures";

const [bolletta, ricetta, contratto] = ARCHIVE;

const messageLine = (page: Page) => page.getByRole("main").getByRole("status");
/** Gli id passati a read_document, nell'ordine: Apri e Modifica aprono l'editor (T5) */
const readIds = (page: Page) =>
  page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "read_document").map((c) => (c.args as { id?: unknown }).id));

test("schede dalla più recente, con il nome e cosa sono, senza spostamenti", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  await expect(docCards(page)).toHaveCount(3);
  await expect(docCards(page).nth(0)).toContainText("Bolletta luce");
  await expect(docCards(page).nth(0)).toContainText("Scansione, 2 pagine");
  await expect(docCards(page).nth(1)).toContainText("Ricetta nonna");
  await expect(docCards(page).nth(1)).toContainText("Scansione, 2 pagine");
  await expect(docCards(page).nth(2)).toContainText("Contratto affitto");
  await expect(docCards(page).nth(2)).toContainText("Scansione, 6 pagine");
  await expect(page.getByRole("main").locator("img")).toHaveCount(3);
  // Nessun errore: la riga dei messaggi non c'è
  await expect(messageLine(page)).toHaveCount(0);
  await expectNoLayoutShift(page);
});

test("il pannello della scelta: dati e data", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  await docCard(page, "Bolletta luce").click();
  for (const text of ["PDF", "2", "300 dpi", "A colori", "842 KB", "Scansionata oggi alle 9.12"]) {
    await expect(docPanel(page)).toContainText(text);
  }
  // Più JPG: il numero dei file
  await docCard(page, "Ricetta nonna").click();
  await expect(docPanel(page)).toContainText("JPG, 2 immagini");
  await expect(docPanel(page)).toContainText("Scansionata ieri alle 17.12");
  await docCard(page, "Contratto affitto").click();
  await expect(docPanel(page)).toContainText("Scansionata il 12 novembre");
  await expectNoLayoutShift(page);
});

test("Apri e Mostra nel Finder passano l'id giusto", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  await docCard(page, "Contratto affitto").click();
  await docPanel(page).getByRole("button", { name: "Mostra nel Finder" }).click();
  await expect.poll(() => backend(page, "revealed")).toEqual([contratto.id]);
  await expect(messageLine(page)).toHaveCount(0);
  // Apri porta la scansione nell'editor, non nell'app predefinita
  await docCard(page, "Ricetta nonna").click();
  await docPanel(page).getByRole("button", { name: "Apri" }).click();
  await expect.poll(() => readIds(page)).toEqual([ricetta.id]);
  await expect(editorTitle(page, /^Ricetta nonna(\.jpg)?$/)).toBeVisible();
  expect(await backend(page, "opened")).toEqual([]);
});

test("Scrivania: Modifica apre un documento recente nell'editor con il suo id, Tutti i documenti porta all'elenco", async ({ page }) => {
  await openApp(page, { scenario: "archivio" });
  const recent = page.getByRole("region", { name: "Recenti" });
  await expect(recent.locator("img")).toHaveCount(3);
  await page.getByRole("button", { name: "Tutti i documenti" }).click();
  await expect(page.getByRole("heading", { name: "Documenti", level: 2 })).toBeVisible();

  await goTo(page, "Scrivania");
  await recent.getByRole("button", { name: /^Modifica Bolletta luce/ }).click();
  await expect.poll(() => readIds(page)).toEqual([bolletta.id]);
  await expect(editorTitle(page, /^Bolletta luce(\.pdf)?$/)).toBeVisible();
  expect(await backend(page, "opened")).toEqual([]);
});

test("un file sparito dall'archivio: Apri lo dice nella riga dei messaggi e resta in Documenti", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  // Cancellato dal Finder dopo l'ultima lettura dell'elenco
  await page.evaluate((id) => {
    const archive = window.__e2e.archive;
    archive.splice(archive.findIndex((e) => e.id === id), 1);
  }, contratto.id);
  await docCard(page, "Contratto affitto").click();
  await docPanel(page).getByRole("button", { name: "Apri" }).click();
  await expect.poll(() => readIds(page)).toEqual([contratto.id]);
  await expect(messageLine(page)).toHaveText(/non c'è più/);
  await expect(page.getByRole("heading", { name: "Documenti", level: 2 })).toBeVisible();
  await expect(docPanel(page).getByRole("heading", { name: "Contratto affitto" })).toBeVisible();
  await expectNoLayoutShift(page);
});

test("Elimina chiede conferma, poi sposta nel Cestino dopo l'Annulla: la scheda non torna", async ({ page }) => {
  await page.clock.install({ time: SCAN_NOW });
  await openApp(page, { scenario: "archivio" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  await goTo(page, "Documenti");
  await expect(docCards(page)).toHaveCount(3);
  await docCard(page, "Bolletta luce").click();
  await docPanel(page).getByRole("button", { name: "Elimina" }).click();
  const question = page.getByRole("alertdialog", { name: "Spostare nel Cestino?" });
  await expect(question).toBeVisible();
  // Niente è ancora spostato
  expect(await backend(page, "trashed")).toEqual([]);

  await question.getByRole("button", { name: "Sposta nel Cestino" }).click();
  await expect(docCard(page, "Bolletta luce")).toHaveCount(0);
  await expect(docCards(page)).toHaveCount(2);
  await page.clock.runFor(6_000);
  await expect.poll(() => backend(page, "trashed")).toEqual([bolletta.id]);
  // Il Cestino non passa da delete_scan
  expect(await backend(page, "deleted")).toEqual([]);

  // Rileggendo l'archivio non torna
  await goTo(page, "Scrivania");
  await goTo(page, "Documenti");
  await expect(docCards(page)).toHaveCount(2);
  await expect(docCard(page, "Bolletta luce")).toHaveCount(0);
  await expectBackendHealthy(page);
});

test("Elimina, poi Annulla nella domanda: torna com'era", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  await docCard(page, "Ricetta nonna").click();
  await docPanel(page).getByRole("button", { name: "Elimina" }).click();
  const question = page.getByRole("alertdialog", { name: "Spostare nel Cestino?" });
  await question.getByRole("button", { name: "Annulla" }).click();
  await expect(question).toHaveCount(0);
  await expect(docPanel(page)).toContainText("JPG, 2 immagini");
  expect(await backend(page, "trashed")).toEqual([]);
  await expect(docCards(page)).toHaveCount(3);
});

test("archivio vuoto: Scansiona un foglio apre l'editor in modalità scansione", async ({ page }) => {
  await openSection(page, "Documenti");
  await expect(page.getByText("Qui finisce tutto quello che fai con PrintDesk")).toBeVisible();
  await expect(docCards(page)).toHaveCount(0);
  await expectNoLayoutShift(page);
  await page.getByRole("main").getByRole("button", { name: "Scansiona un foglio" }).click();
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  await expect(scanPanelTitle(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Scansione", exact: true, level: 2 })).toHaveCount(0);
});

test("con l'archivio pieno, Scansiona apre la modalità scansione con la colonna vuota: le scansioni stanno in Documenti", async ({ page }) => {
  await page.clock.setFixedTime(SCAN_NOW);
  await openApp(page, { scenario: "archivio" });
  await expect(page.getByRole("region", { name: "Recenti" }).locator("img")).toHaveCount(3);
  await goTo(page, "Scansione");
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  await restartLayoutWatch(page);
  await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
  // Nessuna pagina dell'archivio nella colonna, e niente letto
  await expect(page.getByRole("region", { name: "Pagine" }).getByRole("button", { name: /^Mostra la pagina/ })).toHaveCount(0);
  expect(await readIds(page)).toEqual([]);
  // Né la scheda dell'ultima scansione né la sua anteprima, né il suo Apri o Finder
  await expect(page.getByRole("region", { name: "Ultima scansione" })).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("img", { name: /^Anteprima di / })).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("button", { name: "Mostra nel Finder" })).toHaveCount(0);
  await expectNoLayoutShift(page);
  expect(await backend(page, "opened")).toEqual([]);
});
