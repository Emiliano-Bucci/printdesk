// Archivio: la pagina Documenti con le schede delle scansioni salvate e il
// pannello della scansione scelta (Apri, Mostra nel Finder ed Elimina con il
// secondo clic di conferma), e l'ultima scansione con la sua anteprima nella
// schermata Scansione.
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
  test,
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
  await expect(docCards(page).nth(0)).toContainText("Scansione · 2 pagine");
  await expect(docCards(page).nth(1)).toContainText("Ricetta nonna");
  await expect(docCards(page).nth(1)).toContainText("Scansione · 2 pagine");
  await expect(docCards(page).nth(2)).toContainText("Contratto affitto");
  await expect(docCards(page).nth(2)).toContainText("Scansione · 6 pagine");
  await expect(page.getByRole("main").locator("img")).toHaveCount(3);
  await expect(messageLine(page)).toHaveText("Le scansioni restano solo su questo Mac, nella cartella di PrintDesk.");
  await expectNoLayoutShift(page);
});

test("il pannello della scelta: file, dettagli e data", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  await docCard(page, "Bolletta luce").click();
  await expect(docPanel(page)).toContainText("Bolletta luce.pdf");
  for (const text of ["PDF", "2", "300 dpi", "A colori", "842 KB", "Scansione · oggi, 09:12"]) {
    await expect(docPanel(page)).toContainText(text);
  }
  // Più JPG: il nome della scansione con il numero dei file
  await docCard(page, "Ricetta nonna").click();
  await expect(docPanel(page)).toContainText("Ricetta nonna (2 JPG)");
  await expect(docPanel(page)).toContainText("JPG, 2 immagini");
  await expect(docPanel(page)).toContainText("ieri, 17:12");
  await docCard(page, "Contratto affitto").click();
  await expect(docPanel(page)).toContainText("Contratto affitto.pdf");
  await expect(docPanel(page)).toContainText("12 nov");
  await expectNoLayoutShift(page);
});

test("Apri e Mostra nel Finder passano l'id giusto", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  await docCard(page, "Contratto affitto").click();
  await docPanel(page).getByRole("button", { name: "Mostra nel Finder" }).click();
  await expect.poll(() => backend(page, "revealed")).toEqual([contratto.id]);
  await expect(messageLine(page)).toHaveText("Le scansioni restano solo su questo Mac, nella cartella di PrintDesk.");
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

test("Elimina chiede un secondo clic, poi toglie la scheda e il file", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  await docCard(page, "Bolletta luce").click();
  await docPanel(page).getByRole("button", { name: "Elimina" }).click();
  await expect(docPanel(page)).toContainText("Clicca di nuovo il cestino per eliminarla dal Mac.");
  // Niente è ancora cancellato
  expect(await backend(page, "deleted")).toEqual([]);

  await docPanel(page).getByRole("button", { name: "Conferma: elimina" }).click();
  await expect(docCard(page, "Bolletta luce")).toHaveCount(0);
  await expect(docCards(page)).toHaveCount(2);
  expect(await backend(page, "deleted")).toEqual([bolletta.id]);

  // Rileggendo l'archivio non torna
  await goTo(page, "Scansione");
  await goTo(page, "Documenti");
  await expect(docCards(page)).toHaveCount(2);
  await expect(docCard(page, "Bolletta luce")).toHaveCount(0);
  await expectBackendHealthy(page);
});

test("Elimina senza il secondo clic: dopo qualche secondo torna com'era", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  await docCard(page, "Ricetta nonna").click();
  await docPanel(page).getByRole("button", { name: "Elimina" }).click();
  await expect(docPanel(page).getByRole("button", { name: "Conferma: elimina" })).toBeVisible();
  await expect(docPanel(page).getByRole("button", { name: "Elimina" })).toBeVisible({ timeout: 6_000 });
  await expect(docPanel(page)).toContainText("JPG, 2 immagini");
  expect(await backend(page, "deleted")).toEqual([]);
  await expect(docCards(page)).toHaveCount(3);
});

test("archivio vuoto: Vai a Scansione porta alla scansione", async ({ page }) => {
  await openSection(page, "Documenti");
  await expect(page.getByText("Ancora nessun documento.")).toBeVisible();
  await expect(docCards(page)).toHaveCount(0);
  await expectNoLayoutShift(page);
  await page.getByRole("button", { name: "Vai a Scansione" }).click();
  await expect(page.getByRole("heading", { name: "Scansione", level: 2 })).toBeVisible();
});

test("Scansione mostra l'ultima dell'archivio con l'anteprima, Apri e Finder", async ({ page }) => {
  // La Scrivania chiede le anteprime dei recenti: si contano solo quelle della Scansione
  await page.clock.setFixedTime(SCAN_NOW);
  await openApp(page, { scenario: "archivio" });
  await expect(page.getByRole("region", { name: "Recenti" }).locator("img")).toHaveCount(3);
  await page.evaluate(() => (window.__e2e.calls.length = 0));
  await goTo(page, "Scansione");
  await restartLayoutWatch(page);
  const last = page.getByRole("region", { name: "Ultima scansione" });
  const preview = last.getByRole("img", { name: "Anteprima di Bolletta luce.pdf" });
  await expect(preview).toBeVisible();
  expect(await preview.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  await expect(last).toContainText("PDF · 2 pagine · 300 dpi · a colori · 842 KB");
  await expect(last).toContainText("oggi, 09:12");
  await expect(scanButton(page)).toBeEnabled();
  await expectNoLayoutShift(page);

  await last.getByRole("button", { name: "Apri" }).click();
  await last.getByRole("button", { name: "Mostra nel Finder" }).click();
  await expect.poll(() => backend(page, "opened")).toEqual([bolletta.id]);
  await expect.poll(() => backend(page, "revealed")).toEqual([bolletta.id]);
  const previews = await page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "scan_preview").map((c) => c.args));
  // Solo per la più recente (StrictMode di sviluppo può chiederla due volte)
  expect(new Set(previews.map((p) => JSON.stringify(p)))).toEqual(new Set([JSON.stringify({ id: bolletta.id })]));
});
