// T21: la manutenzione nella sua riga (tavole cp/stampante-pulizia.html e
// cp/stampante-puliziaincorso.html). La conferma, l'avanzamento e l'esito si
// aprono dentro la riga del comando, non sotto l'elenco; mentre la pulizia
// lavora gli altri comandi sono spenti con «Dopo la pulizia in corso».
//
// Lo scenario "stampante-colore-basso" (src/e2e/scenarios/cp-stampante.ts) è
// quello delle tavole: i comandi "clean", "align", "test-page" di DETAILS; il
// finto backend tiene la stampante occupata per maintenanceBusyMs (150 s:
// «al massimo 3 minuti»).
import type { Locator } from "@playwright/test";
import { backend, expect, test } from "./fixtures";
import { maintenanceButton, maintenanceRow, openPrinterPage, printerTitle } from "./aiuti/stampante";

/** La spiegazione della conferma, come la scrive la tavola cp/stampante-pulizia */
const CLEAN_EXPLAINED =
  "Usa un po' d'inchiostro di tutte e due le cartucce. Dura qualche minuto e alla fine stampa un foglio di controllo: lascia carta nel vassoio.";

test("manutenzione: conferma della pulizia", async ({ page }) => {
  await openPrinterPage(page, "stampante-colore-basso");
  await expect(printerTitle(page, "Pronta")).toBeVisible();
  const clean = maintenanceRow(page, "Pulisci le testine");

  await maintenanceButton(page, "Pulisci").click();
  // La conferma è nella riga: la spiegazione, Annulla e Pulisci le testine
  await expect(clean.getByText(CLEAN_EXPLAINED)).toBeVisible();
  await expect(clean.getByRole("button", { name: "Annulla", exact: true })).toBeVisible();
  await expect(clean.getByRole("button", { name: "Pulisci le testine", exact: true })).toBeVisible();

  // Esc la chiude senza mandare niente
  await page.keyboard.press("Escape");
  await expect(clean.getByText(CLEAN_EXPLAINED)).toHaveCount(0);
  await expect(clean.getByRole("button", { name: "Annulla", exact: true })).toHaveCount(0);

  // Anche Annulla
  await maintenanceButton(page, "Pulisci").click();
  await expect(clean.getByText(CLEAN_EXPLAINED)).toBeVisible();
  await clean.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(clean.getByText(CLEAN_EXPLAINED)).toHaveCount(0);

  expect(await backend(page, "maintenance")).toEqual([]);
});

// T39: la conferma aperta non sta attaccata al titolo, e i pulsanti hanno il loro spazio
test("manutenzione: spazi della conferma", async ({ page }) => {
  await openPrinterPage(page, "stampante-colore-basso");
  await maintenanceButton(page, "Pulisci").click();
  const clean = maintenanceRow(page, "Pulisci le testine");
  const box = async (l: Locator) => (await l.boundingBox())!;
  const head = await box(clean.getByRole("button", { expanded: true }));
  const text = await box(clean.getByText(CLEAN_EXPLAINED));
  const cancel = await box(clean.getByRole("button", { name: "Annulla", exact: true }));
  const go = await box(clean.getByRole("button", { name: "Pulisci le testine", exact: true }));
  expect(text.y - (head.y + head.height), "fra la riga e la spiegazione").toBeGreaterThanOrEqual(12);
  expect(Math.min(cancel.y, go.y) - (text.y + text.height), "fra la spiegazione e i pulsanti").toBeGreaterThanOrEqual(16);
  expect(go.x - (cancel.x + cancel.width), "fra un pulsante e l'altro").toBeGreaterThanOrEqual(12);
});

test("manutenzione: pulizia in corso", async ({ page }) => {
  await openPrinterPage(page, "stampante-colore-basso");
  await expect(printerTitle(page, "Pronta")).toBeVisible();
  const clean = maintenanceRow(page, "Pulisci le testine");

  await maintenanceButton(page, "Pulisci").click();
  await clean.getByRole("button", { name: "Pulisci le testine", exact: true }).click();

  // L'avanzamento sta nella riga della pulizia
  await expect(clean).toContainText("In corso: al massimo 3 minuti, poi esce un foglio di controllo");
  await expect(clean.getByRole("progressbar")).toBeVisible();

  // Le altre righe sono spente, e dicono perché
  for (const [title, short] of [
    ["Allinea le cartucce", "Allinea"],
    ["Stampa una pagina di prova", "Stampa"],
  ] as const) {
    await expect(maintenanceRow(page, title)).toContainText("Dopo la pulizia in corso");
    await expect(maintenanceButton(page, short)).toBeDisabled();
  }
  expect(await backend(page, "maintenance")).toEqual(["clean"]);
});

test("manutenzione: fine, quando ha finito lo scrive nella riga", async ({ page }) => {
  await openPrinterPage(page, "stampante-colore-basso");
  await page.evaluate(() => (window.__e2e.maintenanceBusyMs = 1_500));
  const clean = maintenanceRow(page, "Pulisci le testine");

  await maintenanceButton(page, "Pulisci").click();
  await clean.getByRole("button", { name: "Pulisci le testine", exact: true }).click();
  await expect(clean).toContainText("Dovrebbe aver finito", { timeout: 5_000 });
  await expect(clean.getByRole("button", { name: "Chiudi", exact: true })).toBeVisible();
  await expect(maintenanceButton(page, "Allinea")).toBeEnabled();

  await clean.getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(clean).not.toContainText("Dovrebbe aver finito");
  await expect(maintenanceButton(page, "Pulisci")).toBeEnabled();
  expect(await backend(page, "maintenance")).toEqual(["clean"]);
});

test("manutenzione: fine, quando la stampante rifiuta lo scrive nella riga", async ({ page }) => {
  await openPrinterPage(page, "pulizia-rifiutata");
  const clean = maintenanceRow(page, "Pulisci le testine");

  await maintenanceButton(page, "Pulisci").click();
  await clean.getByRole("button", { name: "Pulisci le testine", exact: true }).click();
  await expect(clean).toContainText("ha rifiutato");
  await expect(clean.getByRole("button", { name: "Chiudi", exact: true })).toBeVisible();

  await clean.getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(clean).not.toContainText("ha rifiutato");
  await expect(maintenanceButton(page, "Pulisci")).toBeEnabled();
  expect(await backend(page, "maintenance")).toEqual([]);
});
