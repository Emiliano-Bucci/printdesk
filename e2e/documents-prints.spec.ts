// Documenti (T4): le stampe archiviate nella lista e il pannello di una
// stampa. Scenario "documenti-stampe" (src/e2e/scenarios/archive.ts): le 24
// scansioni di "documenti" più 4 stampe, alle 11.00 del 15 dicembre 2026.
import type { Page } from "@playwright/test";
import { ARCHIVE_24, PRINTS } from "../src/e2e/scenarios";
import { backend, docCard, docCards, docPanel, editorTitle, expect, expectNoLayoutShift, openApp, openSection, test, zoneWord } from "./fixtures";

/** Le stampe dello scenario, per nome del file copiato */
const RELAZIONE = PRINTS[0].entry;
const PRINT_TITLES = ["relazione.pdf", "modulo-firmato.pdf", "foto-mare.jpg", "biglietti-treno.pdf"];

const listColumn = (page: Page) => page.getByRole("region", { name: "Elenco dei documenti" });
const chip = (page: Page, label: string) =>
  page.getByRole("group", { name: "Filtri" }).getByRole("button", { name: new RegExp(`^${label} \\d+$`) });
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
  await expect(chip(page, "Tutti")).toHaveText("Tutti 28");
  await expect(chip(page, "Scansioni")).toHaveText("Scansioni 24");
  await expect(chip(page, "Stampe")).toHaveText("Stampe 4");
  // Le stampe sono tutte di questa settimana: 14 scansioni più 4 stampe
  await expect(chip(page, "Questa settimana")).toHaveText("Questa settimana 18");

  await chip(page, "Stampe").click();
  await expect(chip(page, "Stampe")).toHaveAttribute("aria-pressed", "true");
  await expect(docCards(page)).toHaveCount(PRINTS.length);
  expect(await cardNames(page)).toEqual(PRINT_TITLES);
  // Ogni scheda dice che è una stampa
  for (const card of await docCards(page).all()) await expect(card).toContainText(/Stampa · \d+ pagin[ae]/);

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

test("documenti-pannello-stampa: miniatura, nome, quando, copia salvata, impostazioni e comandi", async ({ page }) => {
  await openPrints(page);
  await chooseRelazione(page);
  const panel = docPanel(page);

  // La miniatura: due fogli, con l'anteprima arrivata
  await expect(panel.locator("img")).toHaveCount(1);
  await expect.poll(() => panel.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  await expect(panel.locator("[data-sheets='2']")).toBeVisible();

  await expect(panel.getByText("Stampato oggi alle 10.40 · 3 pagine, 1,2 MB", { exact: true })).toBeVisible();
  await expect(panel.getByText("Copia del file salvata. Ristampa funziona anche se sposti o cancelli l'originale.", { exact: true })).toBeVisible();

  // Le impostazioni lette da print_settings
  await expect(panel.getByText("Impostazioni usate", { exact: true })).toBeVisible();
  const rows = panel.locator("dl");
  await expect(rows.locator("dt")).toHaveText(["Copie", "Pagine", "Colore", "Carta", "Qualità", "Fronte e retro"]);
  await expect(rows.locator("dd")).toHaveText(["2", "1-2 di 3", "A colori", "A4, carta comune", "Normale", "Sì, in due giri"]);
  // Solo per la stampa scelta (in sviluppo StrictMode può chiederle due volte)
  const reads = (await backend(page, "calls")).filter((c) => c.cmd === "print_settings");
  expect(reads.length).toBeGreaterThan(0);
  expect(new Set(reads.map((c) => (c.args as { id?: unknown } | undefined)?.id))).toEqual(new Set([RELAZIONE.id]));

  // Ristampa così e Cambia e stampa accesi (e2e/reprint.spec.ts), Condividi arriva più avanti
  await expect(panelButton(page, "Ristampa così")).toBeEnabled();
  await expect(panelButton(page, "Cambia e stampa")).toBeEnabled();
  await expect(panelButton(page, "Condividi")).toBeDisabled();
  await expect(panelButton(page, "Condividi")).toHaveAttribute("title", "Arriva più avanti");
  // Niente dei comandi di una scansione
  await expect(panelButton(page, "Apri")).toHaveCount(0);
  await expect(panelButton(page, "Rinomina")).toHaveCount(0);
  await expectNoLayoutShift(page);

  // Mostra nel Finder ed Elimina funzionano come per le scansioni
  await panelButton(page, "Mostra nel Finder").click();
  await expect.poll(() => backend(page, "revealed")).toEqual([RELAZIONE.id]);
  await panelButton(page, "Elimina").click();
  await expect(panel.getByText("Clicca di nuovo il cestino per eliminarla dal Mac.")).toBeVisible();
  await panelButton(page, "Conferma: elimina").click();
  await expect.poll(() => backend(page, "deleted")).toEqual([RELAZIONE.id]);
  await expect(docCard(page, "relazione.pdf")).toHaveCount(0);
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
  await expect(panel.getByText("Stampato oggi alle 10.40 · 3 pagine, 1,2 MB", { exact: true })).toBeVisible();
  await expect(panelButton(page, "Mostra nel Finder")).toBeEnabled();
  await expect(panelButton(page, "Elimina")).toBeEnabled();

  await panelButton(page, "Mostra nel Finder").click();
  await expect.poll(() => backend(page, "revealed")).toEqual([RELAZIONE.id]);
  await panelButton(page, "Elimina").click();
  await panelButton(page, "Conferma: elimina").click();
  await expect.poll(() => backend(page, "deleted")).toEqual([RELAZIONE.id]);
});

test("documenti-pannello-scansione-invariato: una scansione ha Apri, Mostra nel Finder, Rinomina ed Elimina, senza Ristampa", async ({ page }) => {
  await openPrints(page);
  await docCard(page, "Bolletta luce").click();
  const panel = docPanel(page);
  await expect(panel.getByRole("heading", { name: "Bolletta luce", level: 3 })).toBeVisible();
  await expect(panel.getByText("Scansione · oggi, 09:12", { exact: true })).toBeVisible();
  await expect(panel.getByRole("button")).toHaveText(["Apri", "", "", ""]);
  for (const name of ["Apri", "Mostra nel Finder", "Rinomina", "Elimina"]) await expect(panelButton(page, name)).toBeEnabled();
  await expect(panel.getByRole("button", { name: /Ristampa|Cambia e stampa|Condividi/ })).toHaveCount(0);
  await expect(panel.getByText("Dettagli", { exact: true })).toBeVisible();
  await expect(panel.getByText("Impostazioni usate")).toHaveCount(0);
  await expect(panel.getByText(/Copia del file salvata/)).toHaveCount(0);
  // Di una scansione non si chiedono le impostazioni di stampa
  expect((await backend(page, "calls")).filter((c) => c.cmd === "print_settings")).toEqual([]);

  // Apri porta la scansione nell'editor (T5), con read_document e non con l'app predefinita
  await panelButton(page, "Apri").click();
  await expect(editorTitle(page, /^Bolletta luce(\.pdf)?$/)).toBeVisible();
  const read = (await backend(page, "calls")).filter((c) => c.cmd === "read_document").map((c) => (c.args as { id?: unknown }).id);
  expect(read).toEqual([ARCHIVE_24[1].id]);
  expect(await backend(page, "opened")).toEqual([]);
});

test("scrivania-recenti-solo-scansioni: con le stampe in archivio, i recenti sono le ultime 4 scansioni", async ({ page }) => {
  await openApp(page, { scenario: "documenti-stampe" });
  await expect(zoneWord(page)).toHaveText("Pronta.");
  const recent = page.getByRole("region", { name: "Recenti" }).getByRole("button", { name: /^Modifica / });
  // relazione.pdf (oggi alle 10.40) e modulo-firmato.pdf (ieri) sono più recenti di alcune scansioni, ma non ci sono
  await expect(recent).toHaveText([/^Scansione 2026-12-15 09\.40/, /^Bolletta luce/, /^Modulo iscrizione/, /^Ricetta nonna/]);
  const names = ["Scansione 2026-12-15 09.40.pdf", "Bolletta luce.pdf", "Modulo iscrizione.pdf", "Ricetta nonna (2 JPG)"];
  for (const [i, name] of names.entries()) await expect(recent.nth(i)).toHaveAccessibleName(`Modifica ${name}`);
});
