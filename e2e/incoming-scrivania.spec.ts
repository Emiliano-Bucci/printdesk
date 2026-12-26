// I file che arrivano dal Mac (lotto 6, T6), dalla Scrivania e dalle altre
// pagine dell'app: "Apri con" nel Finder e «Stampa con PrintDesk» nel menu PDF
// della finestra di stampa. La parte Rust mette i percorsi in coda
// (incoming.rs) e manda l'evento `document-opened` senza dati; l'interfaccia
// prende i file con take_opened_documents (all'avvio e a ogni evento) e li
// apre nell'editor, come la scelta dal Mac. Nella pagina Stampante, in fondo,
// la scheda «Stampa con PrintDesk» aggiunge il servizio al menu PDF
// (install_pdf_service). Gli avvisi nell'editor (stampa in corso, ritaglio non
// salvato) sono in e2e/incoming-editor.spec.ts.
//
// Il finto backend (src/e2e/mockBackend.ts): `__e2e.incoming` è la coda,
// `__e2e.deliver(files)` la riempie e manda l'evento (mockIPC con
// `shouldMockEvents`), `window.__E2E_INCOMING__` sono i file già in coda
// all'avvio. take_opened_documents risponde con la busta di read_document
// (`name` vuoto) e svuota la coda; con `__e2e.takeOpenedError` fallisce.
// `__e2e.pdfService` è `{ installed, error }`: la risposta di
// pdf_service_installed e l'errore di install_pdf_service.
import type { Page } from "@playwright/test";
import type { CommandError } from "../src/api";
import type { IncomingFile } from "../src/e2e/mockBackend";
import { backend, editorTitle, expect, goTo, makePdf, navItem, openApp, printButton, test, zoneWord } from "./fixtures";
import { printerList, printerTitle } from "./aiuti/stampante";

// ——— I file che arrivano ———

/** Un PDF nella coda del Mac, con `pages` pagine A4 */
const pdfFile = (fileName: string, pages: number): IncomingFile => ({
  fileName,
  mime: "application/pdf",
  base64: makePdf(pages).toString("base64"),
});

/** Il PDF della finestra di stampa del Mac: 3 pagine A4, nome con spazi e accenti */
const RICEVUTA = "Ricevuta è pronta.pdf";
const ricevuta = () => pdfFile(RICEVUTA, 3);

/** Mette i file nella coda del Mac e manda `document-opened`, come RunEvent::Opened */
async function deliver(page: Page, files: IncomingFile[]) {
  await page.evaluate((f) => window.__e2e.deliver(f), files);
}

const callsOf = (page: Page, cmd: string) => page.evaluate((c) => window.__e2e.calls.filter((x) => x.cmd === c).length, cmd);
/** Quante chiamate a un comando hanno finito (risposto o fallito) */
const doneCallsOf = (page: Page, cmd: string) =>
  page.evaluate((c) => window.__e2e.calls.filter((x) => x.cmd === c && x.doneAt !== undefined).length, cmd);

/** Aspetta che l'interfaccia abbia preso la coda: take_opened_documents chiamato e la coda vuota */
async function expectTaken(page: Page) {
  await expect
    .poll(async () => (await backend(page, "incoming")).length, { message: "la coda dei file arrivati si svuota", timeout: 10_000 })
    .toBe(0);
}

/** Il documento arrivato è aperto nell'editor: nome nell'intestazione, pagine, Stampa acceso */
async function expectOpened(page: Page, name: string, pages: number) {
  await expect(editorTitle(page, name)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("main").getByText(`${pages} pagine, A4, dal Mac`, { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(printButton(page)).toHaveText(`Stampa ${pages} pagine`);
  await expect(printButton(page)).toBeEnabled();
}

/** Quanto si aspetta per vedere che un documento tenuto da parte non si apre da solo */
const HOLD_MS = 800;

// ——— T6/AC1 ———

// T6/AC1
test("arrivo-apre-l-editor: all'evento document-opened l'app chiama take_opened_documents e apre l'editor con il PDF arrivato", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  // Da un'altra pagina: l'editor si apre da dovunque, come la scelta dal Mac
  await goTo(page, "Documenti");
  const before = await callsOf(page, "take_opened_documents");

  await deliver(page, [ricevuta()]);
  await expect
    .poll(() => callsOf(page, "take_opened_documents"), { message: "take_opened_documents chiamato all'evento", timeout: 10_000 })
    .toBeGreaterThan(before);
  await expectTaken(page);
  await expectOpened(page, RICEVUTA, 3);
});

// ——— T6/AC3 ———

// T6/AC3
test("arrivo-prima-dell-avvio: un file già in coda all'avvio si apre nell'editor senza aspettare l'evento", async ({ page }) => {
  // Arrivato prima della finestra: è già in coda quando l'app parte, e nessun evento lo annuncia
  await page.addInitScript((files) => {
    window.__E2E_INCOMING__ = files;
  }, [ricevuta()]);
  await openApp(page);

  await expectOpened(page, RICEVUTA, 3);
  await expectTaken(page);
  expect(await callsOf(page, "take_opened_documents"), "letto all'avvio").toBeGreaterThanOrEqual(1);
});

// ——— T6/AC5 ———

// T6/AC5
test("arrivo-errore-ignorato: se take_opened_documents fallisce l'app resta sulla pagina in cui era, senza avvisi", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  await goTo(page, "Documenti");
  const before = await doneCallsOf(page, "take_opened_documents");
  const failure: CommandError = { kind: "internal", message: "la coda dei file non si legge" };
  await page.evaluate((e) => {
    window.__e2e.takeOpenedError = e;
  }, failure);

  await deliver(page, [ricevuta()]);
  await expect
    .poll(() => doneCallsOf(page, "take_opened_documents"), { message: "take_opened_documents chiamato (e fallito)", timeout: 10_000 })
    .toBeGreaterThan(before);
  await page.waitForTimeout(HOLD_MS);

  await expect(navItem(page, "Documenti")).toHaveAttribute("aria-current", "page");
  await expect(editorTitle(page, RICEVUTA)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

// ——— «Stampa con PrintDesk» nel menu PDF ———

// T20 (tavola cp/stampante.html): la riga «Stampa con PrintDesk» dell'elenco
// «Dalle altre app», con «Aggiungi» a destra
const SERVICE_TITLE = "Stampa con PrintDesk";
const SERVICE_LINE = /^Aggiunge PrintDesk al menu PDF/;
const SERVICE_FULL = "Aggiunge PrintDesk al menu PDF della finestra di stampa del Mac";
const ADD = /^Aggiungi\b/;
const ADDED = "Nel menu PDF della finestra di stampa c'è «Stampa con PrintDesk».";
const ADD_ERROR = /^Non l'ho aggiunto/;

const main = (page: Page) => page.getByRole("main");
const serviceTitle = (page: Page) => printerList(page, "Dalle altre app").getByText(SERVICE_TITLE, { exact: true });
const addButton = (page: Page) => printerList(page, "Dalle altre app").getByRole("button", { name: ADD });
const addedLine = (page: Page) => main(page).getByText(ADDED, { exact: true });

/** La pagina Stampante, con la risposta di pdf_service_installed e l'errore di install_pdf_service */
async function openPrinterPage(page: Page, service: { installed: boolean; error?: CommandError }) {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  await page.evaluate((s) => {
    window.__e2e.pdfService = { installed: s.installed, error: s.error ?? null };
  }, service);
  await goTo(page, "Stampanti");
  await expect(printerTitle(page, "Pronta")).toBeVisible();
}

// T6/AC8
test("menu-pdf-da-aggiungere: senza il servizio la pagina Stampante ha la scheda «Stampa con PrintDesk» con la riga e «Aggiungi al menu PDF»", async ({
  page,
}) => {
  await openPrinterPage(page, { installed: false });
  await expect(serviceTitle(page)).toBeVisible({ timeout: 10_000 });
  await expect(main(page).getByText(SERVICE_LINE)).toBeVisible();
  await expect(main(page).getByText(SERVICE_LINE)).toHaveText(SERVICE_FULL);
  await expect(addButton(page)).toBeVisible();
  await expect(addButton(page)).toBeEnabled();
  await expect(addedLine(page)).toHaveCount(0);
  expect(await callsOf(page, "pdf_service_installed"), "chiesto all'apertura della pagina").toBeGreaterThanOrEqual(1);
  expect(await callsOf(page, "install_pdf_service"), "niente si installa da solo").toBe(0);
  // T20: la riga sta nell'elenco «Dalle altre app», con il suo titolo
  await expect(main(page).getByRole("heading", { name: "Dalle altre app", exact: true })).toBeVisible();
  await expect(printerList(page, "Dalle altre app").getByRole("button", { name: ADD })).toBeVisible();
});

// T6/AC9
test("menu-pdf-aggiunto: «Aggiungi al menu PDF» chiama install_pdf_service e al posto del pulsante dice che c'è", async ({ page }) => {
  await openPrinterPage(page, { installed: false });
  await expect(addButton(page)).toBeEnabled({ timeout: 10_000 });
  await addButton(page).click();

  await expect(addedLine(page)).toBeVisible({ timeout: 10_000 });
  await expect(addButton(page)).toHaveCount(0);
  await expect(serviceTitle(page)).toBeVisible();
  expect(await callsOf(page, "install_pdf_service")).toBe(1);
});

// T6/AC10
test("menu-pdf-gia-presente: con il servizio già installato la riga c'è subito, senza il pulsante", async ({ page }) => {
  await openPrinterPage(page, { installed: true });
  await expect(serviceTitle(page)).toBeVisible({ timeout: 10_000 });
  await expect(addedLine(page)).toBeVisible({ timeout: 10_000 });
  await expect(addButton(page)).toHaveCount(0);
  expect(await callsOf(page, "pdf_service_installed")).toBeGreaterThanOrEqual(1);
  expect(await callsOf(page, "install_pdf_service")).toBe(0);
});

// T6/AC11
test("menu-pdf-errore: se install_pdf_service fallisce c'è un avviso che comincia con «Non l'ho aggiunto» e il pulsante resta", async ({ page }) => {
  await openPrinterPage(page, { installed: false, error: { kind: "unsupported", message: "l'app non è in Applicazioni" } });
  await expect(addButton(page)).toBeEnabled({ timeout: 10_000 });
  await addButton(page).click();

  await expect(main(page).getByRole("alert").filter({ hasText: ADD_ERROR })).toBeVisible({ timeout: 10_000 });
  await expect(main(page).getByRole("alert").filter({ hasText: ADD_ERROR })).toHaveText(ADD_ERROR);
  await expect(addButton(page)).toBeVisible();
  await expect(addButton(page)).toBeEnabled();
  await expect(addedLine(page)).toHaveCount(0);
  expect(await callsOf(page, "install_pdf_service")).toBe(1);
});
