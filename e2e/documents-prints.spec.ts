// Documenti (T4, contro-proposta T19): le stampe archiviate nella lista e il
// pannello di una stampa. Scenario "documenti-stampe"
// (src/e2e/scenarios/archive.ts): le 24 scansioni di "documenti" più 4
// stampe, alle 11.00 del 15 dicembre 2026.
import type { Page } from "@playwright/test";
import { ARCHIVE_24, PRINTS } from "../src/e2e/scenarios";
import { backend, docCard, docCards, docPanel, editorTitle, expect, expectNoLayoutShift, openSection, test } from "./fixtures";

/** Le stampe dello scenario, per nome del file copiato */
const RELAZIONE = PRINTS[0].entry;
const PRINT_TITLES = ["relazione.pdf", "modulo-firmato.pdf", "foto-mare.jpg", "biglietti-treno.pdf"];

const listColumn = (page: Page) => page.getByRole("region", { name: "Elenco dei documenti" });
const chip = (page: Page, label: string) =>
  page.getByRole("group", { name: "Filtri" }).getByRole("button", { name: new RegExp(`^${label}\\s*\\d+$`) });
const count = (label: string, n: number) => new RegExp(`^${label}\\s*${n}$`);
const cardNames = (page: Page) => listColumn(page).getByRole("listitem").locator("[data-selectable]").allTextContents();
const panelButton = (page: Page, name: string) => docPanel(page).getByRole("button", { name, exact: true });

async function openPrints(page: Page) {
  await openSection(page, "Documenti", { scenario: "documenti-stampe" });
  await expect(docCards(page)).toHaveCount(ARCHIVE_24.length + PRINTS.length);
}

/** Sceglie relazione.pdf e aspetta le sue impostazioni */
async function chooseRelazione(page: Page) {
  await docCard(page, "relazione.pdf").click();
  await expect(docPanel(page).getByRole("heading", { name: "relazione.pdf", level: 3 })).toBeVisible();
}

test("documenti-filtro-stampe: i chip contano scansioni e stampe secondo kind, Stampe mostra solo le stampe", async ({ page }) => {
  await openPrints(page);
  await expect(chip(page, "Tutti")).toHaveText(count("Tutti", 28));
  await expect(chip(page, "Scansioni")).toHaveText(count("Scansioni", 24));
  await expect(chip(page, "Stampe")).toHaveText(count("Stampe", 4));

  await chip(page, "Stampe").click();
  await expect(chip(page, "Stampe")).toHaveAttribute("aria-pressed", "true");
  await expect(docCards(page)).toHaveCount(PRINTS.length);
  expect(await cardNames(page)).toEqual(PRINT_TITLES);
  // Ogni scheda dice che è una stampa
  for (const card of await docCards(page).all()) await expect(card).toContainText(/Stampa, \d+ pagin[ae]/);

  await chip(page, "Scansioni").click();
  await expect(docCards(page)).toHaveCount(ARCHIVE_24.length);
  for (const title of PRINT_TITLES) await expect(docCard(page, title)).toHaveCount(0);
});

test("documenti-copie-sulla-miniatura: una stampa di 2 copie ha due fogli sovrapposti con ×2", async ({ page }) => {
  await openPrints(page);
  const card = docCard(page, "relazione.pdf");
  const copies = card.getByRole("img", { name: "2 copie" });
  await expect(copies).toBeVisible();
  await expect(copies).toHaveText("×2");
  // I due fogli: quello dietro e quello davanti con l'anteprima
  const stack = card.locator("[data-sheets='2']");
  await expect(stack).toBeVisible();
  await expect(stack.locator(":scope > span")).toHaveCount(2);
  await expect(stack.locator("img")).toHaveCount(1);
  // La scheda dice le copie anche a chi non la vede
  await expect(card).toHaveAccessibleName(/2 copie/);

  // Le stampe di una copia e le scansioni hanno un foglio solo, senza ×
  for (const title of ["modulo-firmato.pdf", "foto-mare.jpg", "Bolletta luce"]) {
    await expect(docCard(page, title).locator("[data-sheets]")).toHaveCount(0);
    await expect(docCard(page, title).getByText(/^×\d+$/)).toHaveCount(0);
  }
});

test("documenti-pannello-stampa: anteprima, nome, quando, impostazioni, copia salvata e comandi", async ({ page }) => {
  await openPrints(page);
  await chooseRelazione(page);
  const panel = docPanel(page);

  // L'anteprima arrivata
  await expect(panel.locator("img")).toHaveCount(1);
  await expect.poll(() => panel.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);

  await expect(panel.getByText("Stampata oggi alle 10.40", { exact: true })).toBeVisible();
  await expect(panel.getByText("Ne ho tenuto una copia: la ristampi anche se sposti o cancelli il file originale.", { exact: true })).toBeVisible();

  // Le impostazioni lette da print_settings
  const rows = panel.locator("dl");
  await expect(rows.locator("dt")).toHaveText(["Copie", "Pagine", "Colore", "Carta", "Margini", "Fronte e retro"]);
  await expect(rows.locator("dd")).toHaveText(["2", "Tutte e 3", "A colori", "A4, comune", "Normali", "No"]);
  // Solo per la stampa scelta (in sviluppo StrictMode può chiederle due volte)
  const reads = (await backend(page, "calls")).filter((c) => c.cmd === "print_settings");
  expect(reads.length).toBeGreaterThan(0);
  expect(new Set(reads.map((c) => (c.args as { id?: unknown } | undefined)?.id))).toEqual(new Set([RELAZIONE.id]));

  // Ristampa così e Cambia e stampa accesi (e2e/reprint.spec.ts), Condividi anche (e2e/editor-out.spec.ts)
  await expect(panelButton(page, "Ristampa così")).toBeEnabled();
  await expect(panelButton(page, "Cambia e stampa")).toBeEnabled();
  await expect(panelButton(page, "Condividi")).toBeEnabled();
  await expect(panelButton(page, "Condividi")).not.toHaveAttribute("title");
  // Niente dei comandi di una scansione
  await expect(panelButton(page, "Apri")).toHaveCount(0);
  await expect(panelButton(page, "Stampa")).toHaveCount(0);
  await expectNoLayoutShift(page);

  // Mostra nel Finder ed Elimina funzionano come per le scansioni
  await panelButton(page, "Mostra nel Finder").click();
  await expect.poll(() => backend(page, "revealed")).toEqual([RELAZIONE.id]);
  await panelButton(page, "Elimina").click();
  await page.getByRole("alertdialog", { name: "Spostare nel Cestino?" }).getByRole("button", { name: "Sposta nel Cestino" }).click();
  await expect(docCard(page, "relazione.pdf")).toHaveCount(0);
  await expect(page.getByText("relazione.pdf è nel Cestino", { exact: true })).toBeVisible();
  await expect(panel.getByText("Scegli un documento")).toBeVisible();
});

test("documenti-pannello-stampa-senza-impostazioni: print_settings fallisce, restano Mostra nel Finder ed Elimina", async ({ page }) => {
  await openPrints(page);
  await page.evaluate((id) => window.__e2e.brokenPrintSettings.push(id), RELAZIONE.id);
  await chooseRelazione(page);
  const panel = docPanel(page);

  await expect(panel.getByText("Impostazioni non disponibili", { exact: true })).toBeVisible();
  await expect(panel.locator("dl")).toHaveCount(0);
  // Il resto del pannello c'è come sempre
  await expect(panel.getByText("Stampata oggi alle 10.40", { exact: true })).toBeVisible();
  await expect(panelButton(page, "Mostra nel Finder")).toBeEnabled();
  await expect(panelButton(page, "Elimina")).toBeEnabled();

  await panelButton(page, "Mostra nel Finder").click();
  await expect.poll(() => backend(page, "revealed")).toEqual([RELAZIONE.id]);
  await panelButton(page, "Elimina").click();
  await expect(page.getByRole("alertdialog", { name: "Spostare nel Cestino?" })).toBeVisible();
});

test("documenti-pannello-scansione: una scansione ha Apri e Stampa, senza Ristampa", async ({ page }) => {
  await openPrints(page);
  await docCard(page, "Bolletta luce").click();
  const panel = docPanel(page);
  await expect(panel.getByRole("heading", { name: "Bolletta luce", level: 3 })).toBeVisible();
  await expect(panel.getByText("Scansionata oggi alle 9.12", { exact: true })).toBeVisible();
  for (const name of ["Apri", "Stampa", "Condividi", "Mostra nel Finder", "Rinomina", "Elimina"]) await expect(panelButton(page, name)).toBeEnabled();
  await expect(panel.getByRole("button", { name: /Ristampa|Cambia e stampa/ })).toHaveCount(0);
  await expect(panel.getByText(/Ne ho tenuto una copia/)).toHaveCount(0);
  // Di una scansione non si chiedono le impostazioni di stampa
  expect((await backend(page, "calls")).filter((c) => c.cmd === "print_settings")).toEqual([]);

  // Apri porta la scansione nell'editor (T5), con read_document e non con l'app predefinita
  await panelButton(page, "Apri").click();
  await expect(editorTitle(page, /^Bolletta luce(\.pdf)?$/)).toBeVisible();
  const read = (await backend(page, "calls")).filter((c) => c.cmd === "read_document").map((c) => (c.args as { id?: unknown }).id);
  expect(read).toEqual([ARCHIVE_24[1].id]);
  expect(await backend(page, "opened")).toEqual([]);
});
