// Salva in Documenti dopo un ritaglio (lotto 3, T4): con almeno una pagina
// ritagliata l'intestazione dell'editor mostra "Salva in Documenti", che
// chiama save_pages e crea un documento nuovo (PDF) "<nome> ritagliato".
// L'originale non cambia.
//
// La busta di save_pages è quella di archive/pages.rs (T1): 4 byte con la
// lunghezza dell'intestazione (u32 little endian), l'intestazione JSON
// `{ name, dpi, pages: [lunghezza di ogni pagina] }`, poi i byte delle pagine
// JPEG. Il finto backend la legge come Rust (una busta che non torna, o una
// pagina che non è un JPEG, è un errore `invalid-pages`) e tiene in
// `__e2e.savedPages` quello che ha ricevuto, con le misure di ogni pagina.
//
// Il documento delle prove è un PDF A4 di 3 pagine: le pagine non ritagliate
// arrivano come JPEG A4 a 300 dpi (2480 × 3508), quella ritagliata con la
// proporzione 1:1 come un quadrato grande quanto il rettangolo applicato.
import type { Page } from "@playwright/test";
import type { ArchiveEntry, CommandError } from "../src/api";
import type { SavedPages } from "../src/e2e/mockBackend";
import { A4_300DPI, backend, docCards, editorTitle, expect, goTo, makePdf, openPrint, printButton, test } from "./fixtures";

const SAVE = "Salva in Documenti";
/** I pixel per millimetro delle pagine salvate (300 dpi) */
const PX_PER_MM = 300 / 25.4;
/** Il nome del documento nuovo: "<nome> ritagliato", con o senza l'estensione del file */
const SAVED_NAME = /^relazione(\.pdf)? ritagliato$/;
/** L'errore di save_pages in AC4: il motivo che l'editor deve mostrare */
const DISK_FULL: CommandError = { kind: "archive", message: "non c'è più spazio sul disco" };

const relazione = () => ({ name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) });

/** L'intestazione dell'editor: il nome del documento, cosa contiene, Chiudi */
const docHead = (page: Page) =>
  page.getByRole("main").locator("header").filter({ has: page.getByRole("heading", { level: 2 }) });
const saveButton = (page: Page) => docHead(page).getByRole("button", { name: SAVE });
/** Preme "Salva in Documenti" nell'intestazione */
async function pressSave(page: Page) {
  await expect(saveButton(page)).toBeVisible();
  await saveButton(page).click();
}
/** Un pulsante "Salva in Documenti" ovunque nella pagina */
const anySaveButton = (page: Page) => page.getByRole("button", { name: SAVE });

const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Pagina sul foglio" });
const cropButton = (page: Page) => toolbar(page).getByRole("button", { name: "Ritaglia" });
const cropHeading = (page: Page) => page.getByRole("heading", { name: "Ritaglia e raddrizza" });
const cropPanel = (page: Page) => page.getByRole("complementary").filter({ has: cropHeading(page) });
/** La riga che dice com'è andata la ricerca dei bordi ("già dritti", "raddrizzati di N°", "non trovati") */
const EDGES = /^(Bordi del foglio trovati|Bordi non trovati)/;

/** Il numero di un campo delle misure del ritaglio, in mm */
async function mm(page: Page, label: RegExp): Promise<number> {
  const field = cropPanel(page).getByLabel(label);
  const raw = await field.evaluate((el) => ("value" in el && typeof el.value === "string" ? el.value : (el.textContent ?? "")));
  const n = Number.parseInt(raw.replace(/[^\d]/g, ""), 10);
  expect(Number.isFinite(n), `misura non leggibile: "${raw}"`).toBe(true);
  return n;
}
const measures = async (page: Page) => ({ width: await mm(page, /larg/i), height: await mm(page, /alt/i) });

/** Apre il ritaglio sulla pagina mostrata e aspetta la ricerca dei bordi */
async function openCrop(page: Page) {
  await expect(cropButton(page)).toBeEnabled();
  await cropButton(page).click();
  await expect(cropHeading(page)).toBeVisible();
  await expect(page.getByText(EDGES)).toBeVisible({ timeout: 10_000 });
}

/**
 * Ritaglia la pagina mostrata in un quadrato (proporzione 1:1) e applica.
 * Restituisce le misure del rettangolo applicato, in mm.
 */
async function cropSquare(page: Page) {
  await openCrop(page);
  await cropPanel(page).getByRole("button", { name: "1:1", exact: true }).click();
  await expect.poll(async () => {
    const s = await measures(page);
    return Math.abs(s.width - s.height);
  }).toBeLessThanOrEqual(1);
  const size = await measures(page);
  await cropPanel(page).getByRole("button", { name: "Applica" }).click();
  await expect(cropHeading(page)).toHaveCount(0);
  await expect(cropButton(page)).toBeVisible();
  return size;
}

/** L'editor con relazione.pdf (3 pagine A4), aspettando che sia contato */
async function openRelazione(page: Page, scenario?: "archivio") {
  await openPrint(page, { file: relazione(), ...(scenario && { scenario }) });
  await expect(printButton(page)).toHaveText("Stampa 3 pagine");
}

/** Va alla pagina n (1, 2, 3) del documento */
async function showPage(page: Page, n: number) {
  for (let at = 1; at < n; at++) await page.getByRole("button", { name: "Pagina successiva" }).click();
  await expect(page.getByText(`Pagina ${n} di 3 da stampare`)).toBeVisible();
}

const savedPages = (page: Page) => backend(page, "savedPages") as Promise<SavedPages[]>;
const archive = (page: Page) => backend(page, "archive") as Promise<ArchiveEntry[]>;
const saveCalls = (page: Page) => page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "save_pages").length);

/** Aspetta il primo documento salvato da save_pages */
async function firstSaved(page: Page): Promise<SavedPages> {
  await expect.poll(async () => (await savedPages(page)).length, { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
  return (await savedPages(page))[0];
}

/** Una pagina salvata è un A4 a 300 dpi, intero */
function expectA4(got: { width: number; height: number }, note: string) {
  expect(Math.abs(got.width - A4_300DPI.width), `${note}: ${got.width} × ${got.height} px`).toBeLessThanOrEqual(6);
  expect(Math.abs(got.height - A4_300DPI.height), `${note}: ${got.width} × ${got.height} px`).toBeLessThanOrEqual(6);
}

/** Una pagina salvata è grande quanto il rettangolo applicato, a 300 dpi */
function expectCropped(got: { width: number; height: number }, size: { width: number; height: number }, note: string) {
  const expected = { width: size.width * PX_PER_MM, height: size.height * PX_PER_MM };
  const text = `${note}: ${got.width} × ${got.height} px, rettangolo di ${size.width} × ${size.height} mm`;
  expect(Math.abs(got.width - expected.width), text).toBeLessThanOrEqual(6);
  expect(Math.abs(got.height - expected.height), text).toBeLessThanOrEqual(6);
}

// T4/AC1
test("salva-in-documenti-solo-dopo-un-ritaglio: il pulsante compare nell'intestazione solo con una pagina ritagliata", async ({
  page,
}) => {
  await openRelazione(page);
  await expect(docHead(page)).toBeVisible();
  // Senza ritagli non c'è, né nell'intestazione né altrove
  await expect(anySaveButton(page)).toHaveCount(0);

  // Un ritaglio annullato con Esc non conta
  await openCrop(page);
  await page.keyboard.press("Escape");
  await expect(cropHeading(page)).toHaveCount(0);
  await expect(cropButton(page)).toBeVisible();
  await expect(anySaveButton(page)).toHaveCount(0);

  // Applicato il ritaglio, il pulsante è nell'intestazione dell'editor
  await cropSquare(page);
  await expect(saveButton(page)).toBeVisible();
  await expect(saveButton(page)).toBeEnabled();
  await expect(anySaveButton(page)).toHaveCount(1);
  // Comparire non salva niente
  expect(await saveCalls(page)).toBe(0);
});

// T4/AC2
test("salva-in-documenti-manda-le-pagine: save_pages riceve nome, risoluzione e tutte le pagine in ordine, quella ritagliata già ritagliata", async ({
  page,
}) => {
  await openRelazione(page);
  // La pagina in mezzo, così si vede anche l'ordine
  await showPage(page, 2);
  const size = await cropSquare(page);

  await pressSave(page);
  const saved = await firstSaved(page);
  expect(saved.name, "il nome del documento nuovo").toMatch(SAVED_NAME);
  expect(saved.dpi, "la risoluzione delle pagine").toBe(300);
  expect(saved.pages, "tutte le pagine del documento").toHaveLength(3);
  expectA4(saved.pages[0], "pagina 1");
  expectCropped(saved.pages[1], size, "pagina 2, ritagliata");
  expectA4(saved.pages[2], "pagina 3");

  // Una sola chiamata
  await page.waitForTimeout(1_000);
  expect(await saveCalls(page), "save_pages chiamato più di una volta").toBe(1);
});

// T4/AC3
test("salva-in-documenti-nuovo-in-cima: dopo il salvataggio l'editor lo dice e il documento nuovo è in cima a Documenti", async ({
  page,
}) => {
  await openRelazione(page, "archivio");
  const before = await archive(page);
  await cropSquare(page);

  await pressSave(page);
  const saved = await firstSaved(page);
  const after = await archive(page);
  expect(after, "una voce in più nell'archivio").toHaveLength(before.length + 1);
  const entry = after[0];
  expect(entry.name).toBe(saved.name);
  expect(entry.name).toMatch(SAVED_NAME);
  expect(entry.pages).toBe(3);
  // L'originale e gli altri documenti restano com'erano
  expect(after.slice(1)).toEqual(before);

  await expect(page.getByRole("main").getByText(`Salvato in Documenti: ${entry.name}`)).toBeVisible({ timeout: 10_000 });
  // Il documento aperto resta quello di prima
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect(printButton(page)).toHaveText("Stampa 3 pagine");

  await goTo(page, "Documenti");
  await expect(docCards(page)).toHaveCount(before.length + 1);
  await expect(docCards(page).first()).toContainText(entry.name);
  for (const [k, old] of before.entries()) await expect(docCards(page).nth(k + 1)).toContainText(old.name);
});

// T4/AC4
test("salva-in-documenti-errore: se save_pages fallisce l'editor mostra il motivo e il documento resta aperto com'è", async ({
  page,
}) => {
  await openRelazione(page, "archivio");
  const before = await archive(page);
  const size = await cropSquare(page);
  await page.evaluate((error) => {
    window.__e2e.savePagesError = error;
  }, DISK_FULL);

  await pressSave(page);
  await expect(page.getByRole("main").getByText(new RegExp(DISK_FULL.message))).toBeVisible({ timeout: 20_000 });
  expect(await saveCalls(page), "save_pages chiamato").toBeGreaterThanOrEqual(1);
  await expect(page.getByText(/^Salvato in Documenti/)).toHaveCount(0);
  expect(await archive(page), "l'archivio non cambia").toEqual(before);

  // Il documento resta aperto com'era: lo stesso nome, le stesse pagine, il ritaglio
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect(printButton(page)).toHaveText("Stampa 3 pagine");
  await expect(saveButton(page)).toBeVisible();
  await expect(saveButton(page)).toBeEnabled();

  // Tolto il guasto si salva lo stesso documento: tre pagine, la prima ritagliata
  await page.evaluate(() => {
    window.__e2e.savePagesError = null;
  });
  await pressSave(page);
  const saved = await firstSaved(page);
  expect(saved.pages).toHaveLength(3);
  expectCropped(saved.pages[0], size, "pagina 1, ritagliata");
  expectA4(saved.pages[1], "pagina 2");
  expectA4(saved.pages[2], "pagina 3");
});
