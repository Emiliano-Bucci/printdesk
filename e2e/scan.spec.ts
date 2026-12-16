// Scansione: dal vetro e dall'alimentatore, con l'avanzamento che arriva sul
// Channel di start_scan, l'esito nella riga di stato e la scansione salvata
// nell'archivio. Errori e scansioni incomplete a parole.
import type { Page } from "@playwright/test";
import {
  backend,
  chooseFiles,
  editorTitle,
  expect,
  expectBackendHealthy,
  expectNoLayoutShift,
  goTo,
  holdJobs,
  lastScan,
  makePdf,
  openSection,
  printButton,
  restartLayoutWatch,
  scanButton,
  sheetsBox,
  statusLine,
  test,
  zoneWord,
  type ScenarioName,
} from "./fixtures";

/** Con l'ora fissa delle prove (SCAN_NOW) */
const NAME = "Scansione 2026-12-15 10.12";

const choose = (page: Page, group: string, option: string) =>
  page.getByRole("group", { name: group }).getByRole("button", { name: option, exact: true }).click();

/** Scansione aperta, scanner trovato: si può partire */
async function openScan(page: Page, scenario?: ScenarioName) {
  await openSection(page, "Scansione", { scenario });
  await expect(scanButton(page)).toBeEnabled();
}

test("dal vetro: Scansiona, avanzamento, salvata con l'anteprima, poi nell'Archivio", async ({ page }) => {
  await openScan(page);
  await expect(statusLine(page)).toHaveText("Metti il foglio sul vetro a faccia in giù, contro l'angolo segnato.");
  await expect(lastScan(page)).toContainText("Qui compare l'ultima scansione.");
  await expectNoLayoutShift(page);

  await holdJobs(page, true);
  await scanButton(page).click();
  await expect(zoneWord(page)).toHaveText("In scansione.");
  await expect(statusLine(page)).toHaveText("Scansiono…");
  // Durante la scansione le scelte restano visibili ma ferme
  await expect(page.getByRole("group", { name: "Formato" }).getByRole("button", { name: "PDF" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Annulla" })).toBeEnabled();
  await holdJobs(page, false);

  await expect(statusLine(page)).toHaveText(`Salvata nell'archivio: ${NAME}.pdf.`, { timeout: 5_000 });
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await expect(lastScan(page)).toContainText(`${NAME}.pdf`);
  await expect(lastScan(page)).toContainText("PDF · 1 pagina · 300 dpi · a colori · 421 KB");
  await expect(lastScan(page)).toContainText("oggi, 10:12");
  const preview = lastScan(page).getByRole("img", { name: `Anteprima di ${NAME}.pdf` });
  await expect(preview).toBeVisible();
  // Il JPEG di scan_preview si è aperto davvero
  expect(await preview.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  await expect(lastScan(page).getByRole("button", { name: "Apri" })).toBeEnabled();

  expect(await backend(page, "scans")).toEqual([
    { settings: { source: "platen", resolution: 300, color: "color" }, format: "pdf", name: NAME },
  ]);
  expect(await backend(page, "scanEvents")).toEqual([
    { event: "started" },
    { event: "scanning", page: 1 },
    { event: "pageReceived", page: 1, bytes: 419_300 },
    { event: "saving" },
  ]);
  await expectNoLayoutShift(page);

  await goTo(page, "Documenti");
  const row = page.getByRole("listitem").filter({ hasText: `${NAME}.pdf` });
  await expect(row).toContainText("PDF · 1 pagina · 300 dpi · a colori · 421 KB");
  await expect(row).toContainText("oggi, 10:12");
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await expectBackendHealthy(page);
});

test("dall'alimentatore: tre pagine in JPG a grigi, 200 dpi", async ({ page }) => {
  await openScan(page);
  await choose(page, "Da dove", "Alimentatore");
  await choose(page, "Colore", "Grigi");
  await choose(page, "Qualità", "200 dpi");
  await choose(page, "Formato", "JPG");
  // Lo stato dell'alimentatore arriva da scanner_status
  await expect(statusLine(page)).toHaveText("Fogli pronti nell'alimentatore.");
  await scanButton(page).click();

  await expect(statusLine(page)).toHaveText("Salvata nell'archivio: 3 immagini.", { timeout: 8_000 });
  await expect(lastScan(page)).toContainText(`${NAME} (3 JPG)`);
  await expect(lastScan(page)).toContainText("JPG · 3 pagine · 200 dpi · in grigi · 1,3 MB");

  expect((await backend(page, "scans"))[0]).toEqual({
    settings: { source: "feeder", resolution: 200, color: "gray" },
    format: "jpeg",
    name: NAME,
  });
  // Ogni pagina annunciata, poi arrivata, nell'ordine
  expect(await backend(page, "scanEvents")).toEqual([
    { event: "started" },
    { event: "scanning", page: 1 },
    { event: "pageReceived", page: 1, bytes: 419_300 },
    { event: "scanning", page: 2 },
    { event: "pageReceived", page: 2, bytes: 426_600 },
    { event: "scanning", page: 3 },
    { event: "pageReceived", page: 3, bytes: 433_900 },
    { event: "saving" },
  ]);
  const [entry] = await backend(page, "archive");
  expect(entry.files).toEqual([`${NAME} – 1.jpg`, `${NAME} – 2.jpg`, `${NAME} – 3.jpg`]);
  // Le scelte si ricordano
  await page.reload();
  await goTo(page, "Scansione");
  await expect(page.getByRole("group", { name: "Da dove" }).getByRole("button", { name: "Alimentatore" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("group", { name: "Formato" }).getByRole("button", { name: "JPG" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("alimentatore vuoto: lo dice prima e dopo, e non salva niente", async ({ page }) => {
  await openScan(page, "alimentatore-vuoto");
  await choose(page, "Da dove", "Alimentatore");
  await expect(statusLine(page)).toHaveText("L'alimentatore è vuoto: metti i fogli a faccia in su.");
  await scanButton(page).click();

  await expect(statusLine(page)).toHaveText("Non ci sono fogli nell'alimentatore. Mettili a faccia in su e riprova.");
  await expect(scanButton(page)).toBeEnabled();
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await expect(lastScan(page)).toContainText("Qui compare l'ultima scansione.");
  expect(await backend(page, "archive")).toEqual([]);
  expect(await backend(page, "scanEvents")).toEqual([]);
  await expectNoLayoutShift(page);
});

test("l'alimentatore si inceppa dopo 2 pagine: scansione incompleta, ma le 2 pagine sono salvate", async ({ page }) => {
  await openScan(page, "alimentatore-inceppato");
  await choose(page, "Da dove", "Alimentatore");
  await scanButton(page).click();

  await expect(statusLine(page)).toHaveText(
    "Scansione incompleta: un foglio si è inceppato nell'alimentatore. Ho salvato 2 pagine.",
    { timeout: 8_000 },
  );
  await expect(lastScan(page)).toContainText(`${NAME}.pdf`);
  await expect(lastScan(page)).toContainText("PDF · 2 pagine · 300 dpi · a colori");
  const archive = await backend(page, "archive");
  expect(archive).toHaveLength(1);
  expect(archive[0].pages).toBe(2);
  await expectNoLayoutShift(page);

  await goTo(page, "Documenti");
  await expect(page.getByRole("listitem").filter({ hasText: `${NAME}.pdf` })).toContainText("2 pagine");
});

test("annulla durante la scansione: lo dice e non salva niente", async ({ page }) => {
  await openScan(page);
  await choose(page, "Da dove", "Alimentatore");
  await holdJobs(page, true);
  await scanButton(page).click();
  await expect(statusLine(page)).toHaveText("Scansiono…");

  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(statusLine(page)).toHaveText("Scansione annullata.");
  await expect(scanButton(page)).toBeEnabled();
  expect(await backend(page, "archive")).toEqual([]);
  expect(await page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "cancel_scan").length)).toBe(1);
  await expectNoLayoutShift(page);
});

test("durante una scansione la stampante non si cambia, in nessuna sezione", async ({ page }) => {
  await openScan(page);
  const change = page.getByRole("button", { name: "Cambia stampante" });
  await expect(change).toBeEnabled();

  await holdJobs(page, true);
  await scanButton(page).click();
  await expect(zoneWord(page)).toHaveText("In scansione.");
  await expect(change).toBeDisabled();
  await expect(change).toHaveAttribute("title", "Non durante una scansione");

  // La scansione continua cambiando sezione, e il blocco con lei
  await goTo(page, "Documenti");
  await expect(zoneWord(page)).toHaveText("In scansione.");
  await expect(change).toBeDisabled();
  await goTo(page, "Scrivania");
  await expect(change).toBeDisabled();
  await expect(change).toHaveAttribute("title", "Non durante una scansione");
  // Sulla pagina Stampante c'è una volta sola, nella scheda
  await goTo(page, "Stampante");
  await expect(change).toHaveCount(1);
  await expect(change).toBeDisabled();
  await expect(change).toHaveAttribute("title", "Non durante una scansione");

  await holdJobs(page, false);
  await expect(change).toBeEnabled({ timeout: 5_000 });
  await goTo(page, "Scansione");
  await expect(statusLine(page)).toHaveText(`Salvata nell'archivio: ${NAME}.pdf.`);
});

test("durante una scansione non si stampa: Stampa spento, con il motivo", async ({ page }) => {
  await openScan(page);
  await holdJobs(page, true);
  await scanButton(page).click();
  await expect(zoneWord(page)).toHaveText("In scansione.");

  // Il file si sceglie anche durante una scansione: si arriva nell'editor, con la stampa spenta
  await goTo(page, "Scrivania");
  await chooseFiles(page, { name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) });
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  // Il file contato: il pulsante dice quante pagine prima che si misurino gli spostamenti
  await expect(printButton(page)).toHaveText("Stampa 3 pagine", { timeout: 10_000 });
  await expect(printButton(page)).toBeDisabled();
  await expect(printButton(page)).toHaveAttribute("title", "Non durante una scansione");
  await expect(page.getByRole("main").getByText("Non durante una scansione", { exact: true })).toBeVisible();

  // Finita la scansione si può stampare, e il motivo se ne va senza spostare niente
  await restartLayoutWatch(page);
  await holdJobs(page, false);
  await expect(printButton(page)).toBeEnabled({ timeout: 10_000 });
  await expect(sheetsBox(page)).toHaveText("3 pagine, solo fronte, a colori: 3 fogli A4.");
  await expect(printButton(page)).not.toHaveAttribute("title");
  await expectNoLayoutShift(page);
  expect(await backend(page, "pages")).toEqual([]);
  await expectBackendHealthy(page);
});
