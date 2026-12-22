// Scansione nell'editor in modalità scansione (lotto 4, T6: la schermata
// Scansione non c'è più, il riquadro Scansiona apre l'editor): dal vetro e
// dall'alimentatore, con l'avanzamento che arriva sul Channel di start_scan e
// le pagine nella colonna. Ogni scansione è temporanea: niente in Documenti
// finché non si salva (T7). Le pagine una alla volta, l'alimentatore vuoto o
// inceppato e "Ferma la scansione" dal vetro sono in e2e/scan-multi.spec.ts.
import type { Page } from "@playwright/test";
import {
  backend,
  editorTitle,
  expect,
  expectBackendHealthy,
  expectNoLayoutShift,
  goTo,
  holdJobs,
  openSection,
  scanButton,
  scanPanel,
  statusLine,
  test,
  zoneWord,
  type ScenarioName,
} from "./fixtures";

/** Con l'ora fissa delle prove (SCAN_NOW): il nome che l'app dà alla scansione */
const NAME = "Scansione 2026-12-15 10.12";

const choose = (page: Page, group: string, option: string) =>
  scanPanel(page).getByRole("group", { name: group }).getByRole("button", { name: option, exact: true }).click();
const option = (page: Page, group: string, label: string) =>
  scanPanel(page).getByRole("group", { name: group }).getByRole("button", { name: label, exact: true });

/** La colonna delle pagine e le righe sotto le miniature: "1", "2", "3 · in corso" */
const column = (page: Page) => page.getByRole("region", { name: "Pagine" });
const pageLabels = (page: Page) => column(page).getByText(/^\d+( · in corso)?$/);
const stopButton = (page: Page) => scanPanel(page).getByRole("button", { name: "Ferma la scansione", exact: true });
const anotherButton = (page: Page) => scanPanel(page).getByRole("button", { name: "Un'altra pagina", exact: true });
const callsOf = (page: Page, cmd: string) => page.evaluate((c) => window.__e2e.calls.filter((call) => call.cmd === c).length, cmd);

/** L'editor in modalità scansione, scanner trovato: si può partire */
async function openScan(page: Page, scenario?: ScenarioName) {
  await openSection(page, "Scansione", { scenario });
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
}

test("dal vetro: Scansiona, avanzamento, la pagina nella colonna, niente in Documenti", async ({ page }) => {
  await openScan(page);
  await expect(statusLine(page)).toHaveText("Metti il foglio sul vetro a faccia in giù, contro l'angolo segnato.");
  await expect(pageLabels(page)).toHaveCount(0);

  await holdJobs(page, true);
  await scanButton(page).click();
  // La parola della pillola (T6: lo stato è nella pillola)
  await expect(zoneWord(page)).toHaveText("In scansione");
  await expect(pageLabels(page)).toHaveText(["1 · in corso"]);
  // Durante la scansione le scelte restano visibili ma ferme
  await expect(option(page, "Da dove", "Vetro")).toBeDisabled();
  await expect(option(page, "Qualità", "Documento")).toBeDisabled();
  await expect(stopButton(page)).toBeEnabled();
  await holdJobs(page, false);

  // Arrivata, la pagina è nella colonna e l'editor resta in modalità scansione
  await expect(pageLabels(page)).toHaveText(["1"], { timeout: 10_000 });
  await expect(column(page).getByRole("button", { name: "Mostra la pagina 1" })).toBeVisible();
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  await expect(anotherButton(page)).toBeEnabled();
  await expect(zoneWord(page)).toHaveText("Pronta");

  // Una scansione temporanea a 300 dpi a colori, letta una volta: l'archivio non cambia
  const scans = await backend(page, "scans");
  expect(scans).toHaveLength(1);
  expect(scans[0]).toMatchObject({ settings: { source: "platen", resolution: 300, color: "color" }, name: NAME, keep: "temp" });
  expect(await backend(page, "scanEvents")).toEqual([
    { event: "started" },
    { event: "scanning", page: 1 },
    { event: "pageReceived", page: 1, bytes: 419_300 },
    { event: "saving" },
  ]);
  expect(await callsOf(page, "read_document")).toBe(1);
  expect(await backend(page, "archive")).toEqual([]);
  expect(await backend(page, "tempScans")).toEqual({});
  await expectBackendHealthy(page);
});

test("dall'alimentatore: tre pagine a grigi, Bozza (200 dpi), e le scelte si ricordano", async ({ page }) => {
  await openScan(page);
  await choose(page, "Da dove", "Alimentatore");
  await choose(page, "Colore", "Grigi");
  await choose(page, "Qualità", "Bozza");
  // Lo stato dell'alimentatore arriva da scanner_status
  await expect(statusLine(page)).toHaveText("Fogli pronti nell'alimentatore.");
  await scanButton(page).click();

  // Le 3 pagine nella colonna, nell'ordine
  await expect(pageLabels(page)).toHaveText(["1", "2", "3"], { timeout: 10_000 });
  await expect(anotherButton(page)).toBeEnabled({ timeout: 10_000 });

  const scans = await backend(page, "scans");
  expect(scans).toHaveLength(1);
  expect(scans[0]).toMatchObject({ settings: { source: "feeder", resolution: 200, color: "gray" }, keep: "temp" });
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
  expect(await backend(page, "archive")).toEqual([]);

  // Le scelte si ricordano: riaperta l'app, di nuovo dal riquadro Scansiona
  await page.reload();
  await goTo(page, "Scansione");
  await expect(option(page, "Da dove", "Alimentatore")).toHaveAttribute("aria-pressed", "true");
  await expect(option(page, "Colore", "Grigi")).toHaveAttribute("aria-pressed", "true");
  await expect(option(page, "Qualità", "Bozza")).toHaveAttribute("aria-pressed", "true");
  // Il formato PDF o JPG non c'è più
  await expect(page.getByRole("group", { name: "Formato" })).toHaveCount(0);
});

test("Ferma la scansione dall'alimentatore: cancel_scan una volta, nessuna pagina e niente in Documenti", async ({ page }) => {
  await openScan(page);
  await choose(page, "Da dove", "Alimentatore");
  await holdJobs(page, true);
  await scanButton(page).click();
  await expect(pageLabels(page)).toHaveText(["1 · in corso"]);

  await stopButton(page).click();
  await expect(pageLabels(page)).toHaveCount(0, { timeout: 10_000 });
  await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
  await expect(stopButton(page)).toHaveCount(0);
  expect(await backend(page, "archive")).toEqual([]);
  expect(await callsOf(page, "cancel_scan")).toBe(1);
  expect(await callsOf(page, "read_document")).toBe(0);
  await holdJobs(page, false);
  await expectBackendHealthy(page);
});

test("lasciare l'editor durante una scansione la ferma, e la stampante torna libera", async ({ page }) => {
  await openScan(page);
  await holdJobs(page, true);
  await scanButton(page).click();
  await expect(zoneWord(page)).toHaveText("In scansione");

  // In Documenti la modalità scansione finisce: la scansione si ferma
  await goTo(page, "Documenti");
  await expect.poll(() => callsOf(page, "cancel_scan")).toBe(1);
  await holdJobs(page, false);
  await expect(zoneWord(page)).toHaveText("Pronta", { timeout: 10_000 });
  // «Cambia stampante» sta nella pagina Stampante
  await goTo(page, "Stampante");
  const change = page.getByRole("button", { name: "Cambia stampante" });
  await expect(change).toBeEnabled({ timeout: 5_000 });
  await expect(change).not.toHaveAttribute("title");
  expect(await backend(page, "archive")).toEqual([]);

  // Di nuovo dal riquadro: la colonna è vuota, si riparte da capo
  await goTo(page, "Scansione");
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  await expect(pageLabels(page)).toHaveCount(0);
  await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
  expect(await callsOf(page, "read_document")).toBe(0);
});

test("pronta a scansionare, la modalità scansione resta ferma: niente si sposta da solo", async ({ page }) => {
  await openScan(page);
  await expect(statusLine(page)).toHaveText("Metti il foglio sul vetro a faccia in giù, contro l'angolo segnato.");
  await expectNoLayoutShift(page);
});
