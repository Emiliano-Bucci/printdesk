// La scansione finita si apre nell'editor (lotto 3, T6): salvata la scansione,
// l'app chiama read_document con l'id della voce nuova e apre l'editor con
// quel documento. Dal vetro (una pagina) il ritaglio è già aperto sulla prima
// pagina, con la riga dei bordi; dall'alimentatore (più pagine) l'editor si
// apre con tutte le pagine e il ritaglio chiuso. La scheda "Ultima scansione"
// non c'è più in Scansione. Se il salvataggio nell'archivio fallisce si resta
// in Scansione con l'errore di sempre.
//
// Il finto backend (src/e2e/mockBackend.ts) serve una scansione PDF come un
// PDF A4 di tante pagine quante ne dice la voce: resa a 300 dpi, come la
// scansione, ogni pagina è di 2480 × 3508 px. Con `__e2e.scanSaveError`
// start_scan legge le pagine e poi fallisce nel salvataggio, senza voci nuove.
import type { Locator, Page } from "@playwright/test";
import {
  A4_300DPI,
  backend,
  editorTitle,
  expect,
  goTo,
  lastScan,
  openSection,
  printButton,
  scanButton,
  sentPages,
  statusLine,
  test,
  type ScenarioName,
} from "./fixtures";

/** Il nome di una scansione con l'ora delle prove ("Scansione 2026-12-15 10.12"), con o senza l'estensione */
const SCAN_TITLE = /^Scansione \d{4}-\d{2}-\d{2} \d{2}\.\d{2}(\.(pdf|jpg))?$/;
const scanTitle = (page: Page) => editorTitle(page, SCAN_TITLE);

/** La riga dei bordi del ritaglio, trovati o no */
const EDGES = /^(Bordi del foglio trovati|Bordi non trovati)/;
const edgesLine = (page: Page) => page.getByRole("main").getByText(EDGES);

const cropHeading = (page: Page) => page.getByRole("heading", { name: "Ritaglia e raddrizza" });
const cropPanel = (page: Page) => page.getByRole("complementary").filter({ has: cropHeading(page) });
const cropButton = (page: Page) => page.getByRole("toolbar", { name: "Pagina sul foglio" }).getByRole("button", { name: "Ritaglia" });
const scanHeading = (page: Page) => page.getByRole("heading", { name: "Scansione", exact: true, level: 2 });

/** I pixel per millimetro della pagina resa a 300 dpi */
const PX_PER_MM = 300 / 25.4;

/** Gli id passati a read_document, nell'ordine */
const readIds = (page: Page) =>
  page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "read_document").map((c) => (c.args as { id?: unknown }).id));

/** Quante voci ha l'archivio del finto backend */
const archived = (page: Page) => backend(page, "archive").then((a) => a.length);

const choose = (page: Page, group: string, option: string) =>
  page.getByRole("group", { name: group }).getByRole("button", { name: option, exact: true }).click();

/** Scansione aperta, scanner trovato: si può partire */
async function openScan(page: Page, scenario?: ScenarioName) {
  await openSection(page, "Scansione", { scenario });
  await expect(scanButton(page)).toBeEnabled();
}

/** Il numero di un campo delle misure del ritaglio, in mm */
async function mm(field: Locator): Promise<number> {
  const raw = await field.evaluate((el) => ("value" in el && typeof el.value === "string" ? el.value : (el.textContent ?? "")));
  const n = Number.parseInt(raw.replace(/[^\d]/g, ""), 10);
  expect(Number.isFinite(n), `misura non leggibile: "${raw}"`).toBe(true);
  return n;
}
const measures = async (page: Page) => ({
  width: await mm(cropPanel(page).getByLabel(/larg/i)),
  height: await mm(cropPanel(page).getByLabel(/alt/i)),
});

test("scansione-apre-il-ritaglio: dal vetro, salvata la scansione, read_document con l'id nuovo e l'editor con il ritaglio aperto sulla prima pagina", async ({ page }) => {
  await openScan(page);
  await scanButton(page).click();

  // La voce nuova dell'archivio, e read_document con il suo id (una volta sola)
  await expect.poll(() => archived(page), { timeout: 5_000 }).toBe(1);
  const [entry] = await backend(page, "archive");
  expect(entry).toMatchObject({ kind: "scan", format: "pdf", pages: 1 });
  await expect.poll(() => readIds(page), { timeout: 5_000 }).toEqual([entry.id]);

  // L'editor con quel documento, al posto di Scansione
  await expect(editorTitle(page, new RegExp(`^${entry.name.replace(/\./g, "\\.")}(\\.pdf)?$`))).toBeVisible();
  await expect(scanHeading(page)).toHaveCount(0);

  // Il ritaglio già aperto, con la riga dei bordi
  await expect(cropHeading(page)).toBeVisible();
  await expect(cropPanel(page)).toBeVisible();
  // Solo l'inizio della riga, come dice il criterio: sulla scansione A4 dritta del finto
  // backend è "Bordi del foglio trovati, già dritti: controlla e applica" (CropStage di T3)
  await expect(edgesLine(page)).toBeVisible({ timeout: 10_000 });
  await expect(edgesLine(page)).toHaveText(EDGES);
  expect(await backend(page, "opened")).toEqual([]);
});

test("scansione-ritaglia-e-stampa: Applica nel ritaglio aperto dalla scansione, poi Stampa manda a print_page la pagina ritagliata", async ({ page }) => {
  await openScan(page);
  await scanButton(page).click();
  await expect.poll(() => archived(page), { timeout: 5_000 }).toBe(1);
  await expect(scanTitle(page)).toBeVisible({ timeout: 5_000 });
  await expect(cropHeading(page)).toBeVisible();
  await expect(edgesLine(page)).toBeVisible({ timeout: 10_000 });

  // Un ritaglio quadrato: diverso dalla pagina A4 intera, qualunque cosa abbia trovato la ricerca dei bordi
  const found = await measures(page);
  await cropPanel(page).getByRole("button", { name: "1:1", exact: true }).click();
  await expect.poll(() => measures(page)).not.toEqual(found);
  const square = await measures(page);
  expect(Math.abs(square.width - square.height), JSON.stringify(square)).toBeLessThanOrEqual(1);

  await cropPanel(page).getByRole("button", { name: "Applica" }).click();
  await expect(cropHeading(page)).toHaveCount(0);
  await expect(cropButton(page)).toBeVisible();

  await expect(printButton(page)).toHaveText("Stampa 1 pagina", { timeout: 10_000 });
  await expect(printButton(page)).toBeEnabled();
  await printButton(page).click();
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });

  // Una pagina sola, grande quanto il rettangolo applicato: non la pagina A4 intera
  const sent = await sentPages(page);
  expect(sent).toHaveLength(1);
  const got = { width: sent[0].width, height: sent[0].height };
  expect(got).not.toEqual(A4_300DPI);
  const note = `${got.width} × ${got.height} px, rettangolo di ${square.width} × ${square.height} mm`;
  expect(Math.abs(got.width - square.width * PX_PER_MM), note).toBeLessThanOrEqual(6);
  expect(Math.abs(got.height - square.height * PX_PER_MM), note).toBeLessThanOrEqual(6);
});

test("scansione-alimentatore-apre-l-editor: tre pagine dall'alimentatore aprono l'editor con tutte le pagine, senza il ritaglio", async ({ page }) => {
  await openScan(page);
  await choose(page, "Da dove", "Alimentatore");
  await expect(statusLine(page)).toHaveText("Fogli pronti nell'alimentatore.");
  await scanButton(page).click();

  await expect.poll(() => archived(page), { timeout: 8_000 }).toBe(1);
  const [entry] = await backend(page, "archive");
  expect(entry).toMatchObject({ format: "pdf", pages: 3 });
  await expect.poll(() => readIds(page), { timeout: 5_000 }).toEqual([entry.id]);

  // L'editor con le 3 pagine
  await expect(scanTitle(page)).toBeVisible();
  await expect(printButton(page)).toHaveText("Stampa 3 pagine", { timeout: 10_000 });
  await expect(scanHeading(page)).toHaveCount(0);
  // Il ritaglio resta chiuso: c'è il pulsante per aprirlo, non il ritaglio
  await expect(cropButton(page)).toBeVisible();
  await expect(cropHeading(page)).toHaveCount(0);
  await expect(edgesLine(page)).toHaveCount(0);
});

test("scansione-senza-scheda-del-risultato: finita una scansione, Scansione non mostra più la scheda Ultima scansione", async ({ page }) => {
  // Con un archivio già pieno: la scheda non mostra neanche le scansioni di prima
  await openScan(page, "archivio");
  const before = await archived(page);
  await scanButton(page).click();
  await expect.poll(() => archived(page), { timeout: 5_000 }).toBe(before + 1);
  // Finita la scansione: o la scheda del risultato (com'era) o l'editor
  await expect(lastScan(page).or(scanTitle(page))).toBeVisible({ timeout: 5_000 });

  // Di nuovo in Scansione: nessuna scheda, nessuna anteprima, nessun invito
  await goTo(page, "Scansione");
  await expect(scanHeading(page)).toBeVisible();
  await expect(scanButton(page)).toBeEnabled();
  await expect(lastScan(page)).toHaveCount(0);
  await expect(page.getByRole("main").getByText("Ultima scansione", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Qui compare l'ultima scansione.")).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("img", { name: /^Anteprima di / })).toHaveCount(0);
});

test("scansione-salvataggio-fallito-resta: se il salvataggio nell'archivio fallisce si resta in Scansione con l'errore, senza editor", async ({ page }) => {
  await openScan(page);
  await page.evaluate(() => {
    window.__e2e.scanSaveError = { kind: "archive", message: "spazio esaurito sul disco" };
  });
  await scanButton(page).click();

  // L'errore di sempre, nella riga di Scansione
  await expect(statusLine(page)).toHaveText("Scansione non salvata: spazio esaurito sul disco.", { timeout: 5_000 });
  await expect(scanHeading(page)).toBeVisible();
  await expect(scanButton(page)).toBeEnabled();
  // Niente editor e niente letture: l'archivio non ha voci nuove
  expect(await backend(page, "archive")).toEqual([]);
  expect(await readIds(page)).toEqual([]);
  await expect(scanTitle(page)).toHaveCount(0);
  await expect(cropHeading(page)).toHaveCount(0);
  await expect(printButton(page)).toHaveCount(0);

  // Il disco di nuovo libero: la stessa scansione, salvata, apre l'editor (la prova che la
  // prima volta l'editor mancava per l'errore, non perché non si apre mai)
  await page.evaluate(() => {
    window.__e2e.scanSaveError = null;
  });
  await scanButton(page).click();
  await expect.poll(() => archived(page), { timeout: 5_000 }).toBe(1);
  const [entry] = await backend(page, "archive");
  await expect.poll(() => readIds(page), { timeout: 5_000 }).toEqual([entry.id]);
  await expect(scanTitle(page)).toBeVisible();
  await expect(scanHeading(page)).toHaveCount(0);
});
