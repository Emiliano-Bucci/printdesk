// Archivio: l'elenco delle scansioni salvate, con Apri, Mostra nel Finder ed
// Elimina (con il secondo clic di conferma), e l'ultima scansione con la sua
// anteprima nella schermata Scansione.
import type { Page } from "@playwright/test";
import { ARCHIVE } from "../src/e2e/scenarios";
import { backend, expect, expectBackendHealthy, expectNoLayoutShift, goTo, openApp, openSection, restartLayoutWatch, SCAN_NOW, scanButton, test } from "./fixtures";

const [bolletta, ricetta, contratto] = ARCHIVE;

const rows = (page: Page) => page.getByRole("main").getByRole("listitem");
const row = (page: Page, name: string) => rows(page).filter({ hasText: name });
const messageLine = (page: Page) => page.getByRole("main").getByRole("status");

test("elenco dalla più recente, con nome, dettagli e data, senza spostamenti", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).nth(0)).toContainText("Bolletta luce.pdf");
  await expect(rows(page).nth(0)).toContainText("PDF · 2 pagine · 300 dpi · a colori · 842 KB");
  await expect(rows(page).nth(0)).toContainText("oggi, 09:12");
  // Più JPG: il nome della scansione con il numero dei file
  await expect(rows(page).nth(1)).toContainText("Ricetta nonna (2 JPG)");
  await expect(rows(page).nth(1)).toContainText("JPG · 2 pagine · 200 dpi · in grigi · 1,4 MB");
  await expect(rows(page).nth(1)).toContainText("ieri, 17:12");
  await expect(rows(page).nth(2)).toContainText("Contratto affitto.pdf");
  await expect(rows(page).nth(2)).toContainText("12 nov");
  await expect(messageLine(page)).toHaveText("Le scansioni restano solo su questo Mac, nella cartella di PrintDesk.");
  await expectNoLayoutShift(page);
});

test("Apri e Mostra nel Finder passano l'id giusto", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  await page.getByRole("button", { name: "Apri Ricetta nonna (2 JPG)" }).click();
  await page.getByRole("button", { name: "Mostra Contratto affitto.pdf nel Finder" }).click();
  await expect.poll(() => backend(page, "opened")).toEqual([ricetta.id]);
  await expect.poll(() => backend(page, "revealed")).toEqual([contratto.id]);
  await expect(messageLine(page)).toHaveText("Le scansioni restano solo su questo Mac, nella cartella di PrintDesk.");
});

test("Scrivania: un documento recente si apre con il suo id, Tutti i documenti porta all'elenco", async ({ page }) => {
  await openApp(page, { scenario: "archivio" });
  const recent = page.getByRole("region", { name: "Recenti" });
  await expect(recent.locator("img")).toHaveCount(3);
  await recent.getByRole("button", { name: /^Apri Bolletta luce/ }).click();
  await expect.poll(() => backend(page, "opened")).toEqual([bolletta.id]);

  await page.getByRole("button", { name: "Tutti i documenti" }).click();
  await expect(page.getByRole("heading", { name: "Documenti", level: 2 })).toBeVisible();
});

test("un file sparito dall'archivio: Apri lo dice nella riga sotto il titolo", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  // Cancellato dal Finder dopo l'ultima lettura dell'elenco
  await page.evaluate((id) => {
    const archive = window.__e2e.archive;
    archive.splice(archive.findIndex((e) => e.id === id), 1);
  }, contratto.id);
  await page.getByRole("button", { name: "Apri Contratto affitto.pdf" }).click();
  await expect(messageLine(page)).toHaveText("Non riesco ad aprire il file: scansione non trovata nell'archivio.");
  await expectNoLayoutShift(page);
});

test("Elimina chiede un secondo clic, poi toglie la riga e il file", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  await page.getByRole("button", { name: "Elimina Bolletta luce.pdf" }).click();
  await expect(row(page, "Bolletta luce.pdf")).toContainText("Clicca di nuovo il cestino per eliminarla dal Mac.");
  // Niente è ancora cancellato
  expect(await backend(page, "deleted")).toEqual([]);

  await page.getByRole("button", { name: "Conferma: elimina Bolletta luce.pdf" }).click();
  await expect(row(page, "Bolletta luce.pdf")).toHaveCount(0);
  await expect(rows(page)).toHaveCount(2);
  expect(await backend(page, "deleted")).toEqual([bolletta.id]);

  // Rileggendo l'archivio non torna
  await goTo(page, "Scansione");
  await goTo(page, "Documenti");
  await expect(rows(page)).toHaveCount(2);
  await expect(row(page, "Bolletta luce.pdf")).toHaveCount(0);
  await expectBackendHealthy(page);
});

test("Elimina senza il secondo clic: dopo qualche secondo torna com'era", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  await page.getByRole("button", { name: "Elimina Ricetta nonna (2 JPG)" }).click();
  await expect(page.getByRole("button", { name: "Conferma: elimina Ricetta nonna (2 JPG)" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Elimina Ricetta nonna (2 JPG)" })).toBeVisible({ timeout: 6_000 });
  await expect(row(page, "Ricetta nonna")).toContainText("JPG · 2 pagine");
  expect(await backend(page, "deleted")).toEqual([]);
  await expect(rows(page)).toHaveCount(3);
});

test("archivio vuoto: Vai a Scansione porta alla scansione", async ({ page }) => {
  await openSection(page, "Documenti");
  await expect(page.getByText("Ancora nessuna scansione.")).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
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
