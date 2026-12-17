// La scansione nell'editor (lotto 3, T6, rivisto dal lotto 4, T6): la
// schermata Scansione non c'è più e la scansione si fa nell'editor in
// modalità scansione. La pagina scansionata entra nella colonna e il ritaglio
// non si apre da solo: Ritaglia resta nella barra dell'anteprima, e da lì si
// apre con la riga dei bordi. Se la scansione fallisce, il motivo va nel
// pannello e la colonna resta com'era.
//
// Il finto backend (src/e2e/mockBackend.ts) serve le pagine temporanee come
// JPEG, ognuna con una misura sua. Con `__e2e.scanSaveError` start_scan legge
// le pagine e poi fallisce, senza voci nuove.
import type { Page } from "@playwright/test";
import { backend, editorTitle, expect, openSection, scanButton, scanPanel, statusLine, test, type ScenarioName } from "./fixtures";

/** La riga dei bordi del ritaglio, trovati o no */
const EDGES = /^(Bordi del foglio trovati|Bordi non trovati)/;
const edgesLine = (page: Page) => page.getByRole("main").getByText(EDGES);

const cropHeading = (page: Page) => page.getByRole("heading", { name: "Ritaglia e raddrizza" });
const cropPanel = (page: Page) => page.getByRole("complementary").filter({ has: cropHeading(page) });
const cropButton = (page: Page) => page.getByRole("toolbar", { name: "Pagina sul foglio" }).getByRole("button", { name: "Ritaglia" });
/** Il titolo h2 della schermata Scansione di prima */
const scanHeading = (page: Page) => page.getByRole("heading", { name: "Scansione", exact: true, level: 2 });

const column = (page: Page) => page.getByRole("region", { name: "Pagine" });
const pageLabels = (page: Page) => column(page).getByText(/^\d+( · in corso)?$/);

/** Gli id passati a read_document, nell'ordine */
const readIds = (page: Page) =>
  page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "read_document").map((c) => (c.args as { id?: unknown }).id));

/** L'editor in modalità scansione, scanner trovato: si può partire */
async function openScan(page: Page, scenario?: ScenarioName) {
  await openSection(page, "Scansione", { scenario });
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
}

test("scansione-senza-ritaglio-da-solo: dal vetro la pagina entra nella colonna, il ritaglio resta chiuso e Ritaglia è nella barra", async ({
  page,
}) => {
  await openScan(page);
  await scanButton(page).click();

  // La scansione temporanea letta con read_document, una volta sola
  await expect(pageLabels(page)).toHaveText(["1"], { timeout: 10_000 });
  const ids = await readIds(page);
  expect(ids).toHaveLength(1);
  expect(String(ids[0])).toMatch(/^temp-/);

  // L'editor resta in modalità scansione, al posto della schermata Scansione
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  await expect(scanPanel(page)).toBeVisible();
  await expect(scanHeading(page)).toHaveCount(0);
  // Il ritaglio non si apre da solo: c'è il pulsante per aprirlo
  await expect(cropButton(page)).toBeVisible();
  await expect(cropHeading(page)).toHaveCount(0);
  await expect(edgesLine(page)).toHaveCount(0);
  // Niente in Documenti e niente aperto fuori dall'app
  expect(await backend(page, "archive")).toEqual([]);
  expect(await backend(page, "opened")).toEqual([]);
});

test("scansione-ritaglia-a-mano: Ritaglia apre il ritaglio sulla pagina scansionata, con la riga dei bordi", async ({ page }) => {
  await openScan(page);
  await scanButton(page).click();
  await expect(pageLabels(page)).toHaveText(["1"], { timeout: 10_000 });
  await expect(cropHeading(page)).toHaveCount(0);

  await cropButton(page).click();
  await expect(cropHeading(page)).toBeVisible();
  await expect(cropPanel(page)).toBeVisible();
  // Solo l'inizio della riga: trovati o no, dipende dalla pagina del finto backend
  await expect(edgesLine(page)).toBeVisible({ timeout: 10_000 });
  await expect(edgesLine(page)).toHaveText(EDGES);
  // Niente letture in più: il ritaglio lavora sulla pagina già nell'editor
  expect(await readIds(page)).toHaveLength(1);
});

test("scansione-errore-resta: se start_scan fallisce il motivo va nel pannello, la colonna resta vuota e niente si legge", async ({
  page,
}) => {
  await openScan(page);
  await page.evaluate(() => {
    window.__e2e.scanSaveError = { kind: "archive", message: "spazio esaurito sul disco" };
  });
  await scanButton(page).click();

  // Il motivo, nel riquadro dei consigli del pannello
  await expect(statusLine(page)).toHaveText(/spazio esaurito sul disco/, { timeout: 10_000 });
  await expect(scanButton(page)).toBeEnabled();
  await expect(pageLabels(page)).toHaveCount(0);
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  // Niente letture e niente in Documenti
  expect(await readIds(page)).toEqual([]);
  expect(await backend(page, "archive")).toEqual([]);

  // Il disco di nuovo libero: la stessa scansione arriva nella colonna (la prova che la
  // prima volta la pagina mancava per l'errore, non perché non arriva mai)
  await page.evaluate(() => {
    window.__e2e.scanSaveError = null;
  });
  await scanButton(page).click();
  await expect(pageLabels(page)).toHaveText(["1"], { timeout: 10_000 });
  expect(await readIds(page)).toHaveLength(1);
  await expect(cropHeading(page)).toHaveCount(0);
});
