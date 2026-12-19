// I file che arrivano dal Mac (lotto 6, T6): "Apri con" nel Finder e «Stampa
// con PrintDesk» nel menu PDF della finestra di stampa. La parte Rust mette i
// percorsi in coda (incoming.rs) e manda l'evento `document-opened` senza
// dati; l'interfaccia prende i file con take_opened_documents (all'avvio e a
// ogni evento) e li apre nell'editor, come la scelta dal Mac. Se non può
// (una stampa in corso, un ritaglio non salvato) li tiene da parte e li apre
// dopo. Nella pagina Stampante, in fondo, la scheda «Stampa con PrintDesk»
// aggiunge il servizio al menu PDF (install_pdf_service).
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
import type { IncomingFile, SavedPages } from "../src/e2e/mockBackend";
import {
  A4_300DPI,
  backend,
  editorTitle,
  expect,
  goTo,
  makePdf,
  navItem,
  openApp,
  openPrint,
  printButton,
  sentPages,
  holdJobs,
  test,
  zoneWord,
} from "./fixtures";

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
/** Un altro PDF, di 2 pagine: si distingue da relazione.pdf (3 pagine) già aperto */
const BOLLETTA = "Bolletta.pdf";
const bolletta = () => pdfFile(BOLLETTA, 2);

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
  await expect(page.getByRole("main").getByText(`${pages} pagine · A4 · dal Mac`, { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(printButton(page)).toHaveText(`Stampa ${pages} pagine`);
  await expect(printButton(page)).toBeEnabled();
}

/** Quanto si aspetta per vedere che un documento tenuto da parte non si apre da solo */
const HOLD_MS = 800;

// ——— La stampa ———

const finished = (page: Page) => expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
const firstPageWaiting = (page: Page) => page.getByText(/^0 di 3 fogli stampati · pagina 1/);

// ——— Il pannello, le schede e il ritaglio (come e2e/editor-out.spec.ts) ———

const panel = (page: Page) => page.getByRole("complementary", { name: "Pannello" });
const tablist = (page: Page) => panel(page).getByRole("tablist", { name: "Cosa fare col documento" });
type OutTab = "Stampa" | "Salva" | "Condividi";
const tab = (page: Page, name: OutTab) => tablist(page).getByRole("tab", { name, exact: true });
const tabPanel = (page: Page, name: OutTab) => panel(page).getByRole("tabpanel", { name, exact: true });
const saveTab = (page: Page) => tabPanel(page, "Salva");
const where = (page: Page) => saveTab(page).getByRole("group", { name: "Dove", exact: true });
const whereOption = (page: Page, name: "In Documenti" | "In una cartella") => where(page).getByRole("button", { name, exact: true });
const saveButton = (page: Page) => saveTab(page).getByRole("button", { name: "Salva in Documenti", exact: true });
const folderButton = (page: Page) => saveTab(page).getByRole("button", { name: "Scegli dove salvare", exact: true });

async function chooseTab(page: Page, name: OutTab) {
  await tab(page, name).click();
  await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
  await expect(tabPanel(page, name)).toBeVisible();
}

const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Pagina sul foglio" });
const cropButton = (page: Page) => toolbar(page).getByRole("button", { name: "Ritaglia" });
const cropHeading = (page: Page) => page.getByRole("heading", { name: "Ritaglia e raddrizza" });
const cropPanel = (page: Page) => page.getByRole("complementary").filter({ has: cropHeading(page) });
const EDGES = /^(Bordi del foglio trovati|Bordi non trovati)/;
/** I pixel per millimetro delle pagine salvate (300 dpi) */
const PX_PER_MM = 300 / 25.4;

/** Il numero di un campo delle misure del ritaglio, in mm */
async function mm(page: Page, label: RegExp): Promise<number> {
  const field = cropPanel(page).getByLabel(label);
  const raw = await field.evaluate((el) => ("value" in el && typeof el.value === "string" ? el.value : (el.textContent ?? "")));
  const n = Number.parseInt(raw.replace(/[^\d]/g, ""), 10);
  expect(Number.isFinite(n), `misura non leggibile: "${raw}"`).toBe(true);
  return n;
}
const measures = async (page: Page) => ({ width: await mm(page, /larg/i), height: await mm(page, /alt/i) });

/** Ritaglia in un quadrato (1:1) la pagina mostrata e applica: restituisce le misure in mm */
async function cropSquare(page: Page) {
  await expect(cropButton(page)).toBeEnabled();
  await cropButton(page).click();
  await expect(cropHeading(page)).toBeVisible();
  await expect(page.getByText(EDGES)).toBeVisible({ timeout: 10_000 });
  await cropPanel(page).getByRole("button", { name: "1:1", exact: true }).click();
  await expect
    .poll(async () => {
      const s = await measures(page);
      return Math.abs(s.width - s.height);
    })
    .toBeLessThanOrEqual(1);
  const size = await measures(page);
  await cropPanel(page).getByRole("button", { name: "Applica" }).click();
  await expect(cropHeading(page)).toHaveCount(0);
  await expect(cropButton(page)).toBeVisible();
  return size;
}

/** Una pagina salvata è grande quanto il rettangolo applicato, a 300 dpi (6 px di tolleranza) */
function expectCropped(got: { width: number; height: number }, size: { width: number; height: number }) {
  const want = { width: Math.round(size.width * PX_PER_MM), height: Math.round(size.height * PX_PER_MM) };
  const text = `pagina ritagliata a ${size.width} × ${size.height} mm: ${got.width} × ${got.height} px, attesi ${want.width} × ${want.height}`;
  expect(Math.abs(got.width - want.width), text).toBeLessThanOrEqual(6);
  expect(Math.abs(got.height - want.height), text).toBeLessThanOrEqual(6);
}

const savedPages = (page: Page) => backend(page, "savedPages") as Promise<SavedPages[]>;

// ——— L'avviso del documento arrivato ———

const NOTICE = "È arrivato un documento dal Mac. Salva il ritaglio o chiudi questo documento per aprirlo.";
const OPEN_ARRIVED = "Apri il documento arrivato";
const notice = (page: Page) => panel(page).getByRole("status").filter({ hasText: NOTICE });
const openArrived = (page: Page) => panel(page).getByRole("button", { name: OPEN_ARRIVED, exact: true });

/**
 * relazione.pdf (3 pagine) nell'editor con la pagina 1 ritagliata, poi arriva
 * Bolletta.pdf dal Mac: l'editor lo tiene da parte e mostra l'avviso.
 * Restituisce le misure del ritaglio.
 */
async function arrivalWithUnsavedCrop(page: Page) {
  await openPrint(page);
  await expect(printButton(page)).toHaveText("Stampa 3 pagine");
  const size = await cropSquare(page);
  await deliver(page, [bolletta()]);
  await expectTaken(page);
  await expect(notice(page)).toBeVisible({ timeout: 10_000 });
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect(editorTitle(page, BOLLETTA)).toHaveCount(0);
  return size;
}

/** L'avviso è andato via e Bolletta.pdf è aperto nell'editor */
async function expectArrivedOpened(page: Page) {
  await expectOpened(page, BOLLETTA, 2);
  await expect(editorTitle(page, "relazione.pdf")).toHaveCount(0);
  await expect(notice(page)).toHaveCount(0);
  await expect(openArrived(page)).toHaveCount(0);
}

// ——— T6/AC1 ———

// T6/AC1
test("arrivo-apre-l-editor: all'evento document-opened l'app chiama take_opened_documents e apre l'editor con il PDF arrivato", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta.");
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

// ——— T6/AC2 ———

// T6/AC2
test("arrivo-e-stampa: Stampa sul documento arrivato manda a print_page le sue 3 pagine", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await deliver(page, [ricevuta()]);
  await expectOpened(page, RICEVUTA, 3);

  await printButton(page).click();
  await finished(page);
  const sent = await sentPages(page);
  expect(sent, "le 3 pagine del documento arrivato").toHaveLength(3);
  sent.forEach((p, i) => {
    expect(p.jobName, `invio ${i + 1}`).toMatch(new RegExp(`^Ricevuta è pronta\\.pdf · pagina ${i + 1} di 3\\b`));
    expect([p.width, p.height], `pagina ${i + 1}: A4 a 300 dpi`).toEqual([A4_300DPI.width, A4_300DPI.height]);
  });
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

// ——— T6/AC4 ———

// T6/AC4
test("arrivo-durante-la-stampa: durante una stampa il file arrivato aspetta, l'editor resta sulla stampa, e si apre quando la stampa è finita", async ({
  page,
}) => {
  await openPrint(page);
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(firstPageWaiting(page)).toBeVisible({ timeout: 10_000 });

  await deliver(page, [bolletta()]);
  // Preso dalla coda, ma tenuto da parte: l'editor resta sulla stampa di relazione.pdf
  await expectTaken(page);
  await page.waitForTimeout(HOLD_MS);
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect(editorTitle(page, BOLLETTA)).toHaveCount(0);
  await expect(firstPageWaiting(page)).toBeVisible();
  expect(await sentPages(page), "la stampa va avanti una pagina alla volta").toHaveLength(1);

  // Finita la stampa, il documento arrivato si apre
  await holdJobs(page, false);
  await expectOpened(page, BOLLETTA, 2);
  const sent = await sentPages(page);
  expect(sent, "la stampa di relazione.pdf è finita tutta").toHaveLength(3);
  for (const p of sent) expect(p.jobName).toMatch(/^relazione\.pdf · /);
});

// ——— T6/AC5 ———

// T6/AC5
test("arrivo-errore-ignorato: se take_opened_documents fallisce l'app resta sulla pagina in cui era, senza avvisi", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta.");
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

// ——— T6/AC6 ———

// T6/AC6
test("arrivo-con-ritaglio-non-salvato: con un ritaglio non salvato il file arrivato aspetta, il documento e il ritaglio restano, e il pannello lo dice", async ({
  page,
}) => {
  const size = await arrivalWithUnsavedCrop(page);
  await page.waitForTimeout(HOLD_MS);

  // Il documento resta com'era
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect(editorTitle(page, BOLLETTA)).toHaveCount(0);
  await expect(page.getByRole("main").getByText("3 pagine · A4 · dal Mac", { exact: true })).toBeVisible();
  await expect(printButton(page)).toHaveText("Stampa 3 pagine");

  // L'avviso nel pannello, sopra le schede: role status, senza aria-live (sheetsBox)
  await expect(notice(page)).toHaveText(NOTICE);
  await expect(notice(page)).not.toHaveAttribute("aria-live");
  await expect(openArrived(page)).toBeVisible();
  await expect(openArrived(page)).toBeEnabled();
  const noticeBox = await notice(page).boundingBox();
  const tabsBox = await tablist(page).boundingBox();
  expect(noticeBox && tabsBox && noticeBox.y + noticeBox.height <= tabsBox.y + 1, "l'avviso sta sopra le schede").toBe(true);
  expect(await callsOf(page, "save_pages"), "niente si salva da solo").toBe(0);

  // Il ritaglio è ancora lì: salvato, la pagina 1 è quella ritagliata
  await chooseTab(page, "Salva");
  await saveButton(page).click();
  await expect.poll(async () => (await savedPages(page)).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
  const [saved] = await savedPages(page);
  expect(saved.name).toBe("relazione");
  expect(saved.pages).toHaveLength(3);
  expectCropped(saved.pages[0], size);
});

// ——— T6/AC7 ———

// T6/AC7
test("arrivo-dopo-il-salvataggio: salvato il ritaglio in Documenti, si apre il documento arrivato", async ({ page }) => {
  const size = await arrivalWithUnsavedCrop(page);
  await chooseTab(page, "Salva");
  await expect(whereOption(page, "In Documenti")).toHaveAttribute("aria-pressed", "true");
  await saveButton(page).click();

  await expectArrivedOpened(page);
  const saved = await savedPages(page);
  expect(saved, "il ritaglio salvato una volta").toHaveLength(1);
  expectCropped(saved[0].pages[0], size);
});

// T6/AC7
test("arrivo-dopo-il-salvataggio: salvato il ritaglio in una cartella, si apre il documento arrivato", async ({ page }) => {
  await arrivalWithUnsavedCrop(page);
  await chooseTab(page, "Salva");
  await whereOption(page, "In una cartella").click();
  await expect(whereOption(page, "In una cartella")).toHaveAttribute("aria-pressed", "true");
  await page.evaluate(() => {
    window.__e2e.saveDialog = "/Users/prova/Scrivania/relazione.pdf";
  });
  await folderButton(page).click();

  await expectArrivedOpened(page);
  expect(await backend(page, "exported"), "il ritaglio salvato una volta").toHaveLength(1);
  expect(await callsOf(page, "save_pages")).toBe(0);
});

// T6/AC7
test("arrivo-dopo-il-salvataggio: chiuso il documento col ritaglio, si apre il documento arrivato", async ({ page }) => {
  await arrivalWithUnsavedCrop(page);
  await page.getByRole("main").getByRole("button", { name: "Chiudi", exact: true }).click();

  await expectArrivedOpened(page);
  expect(await callsOf(page, "save_pages"), "chiudere non salva").toBe(0);
});

// T6/AC7
test("arrivo-dopo-il-salvataggio: «Apri il documento arrivato» lo apre subito, lasciando il ritaglio", async ({ page }) => {
  await arrivalWithUnsavedCrop(page);
  await openArrived(page).click();

  await expectArrivedOpened(page);
  expect(await callsOf(page, "save_pages"), "il ritaglio resta lì, non si salva").toBe(0);
  expect(await callsOf(page, "export_document")).toBe(0);
});

// T6/AC7
test("arrivo-dopo-il-salvataggio: finché il ritaglio non è salvato il documento arrivato resta da parte", async ({ page }) => {
  await arrivalWithUnsavedCrop(page);
  // Cambiare scheda non salva niente: l'avviso resta e il documento pure
  await chooseTab(page, "Salva");
  await chooseTab(page, "Stampa");
  await page.waitForTimeout(HOLD_MS);
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect(notice(page)).toBeVisible();
  await expect(editorTitle(page, BOLLETTA)).toHaveCount(0);
});

// ——— «Stampa con PrintDesk» nel menu PDF ———

const SERVICE_TITLE = "Stampa con PrintDesk";
const SERVICE_LINE = /^Aggiunge «Stampa con PrintDesk» al menu PDF/;
const SERVICE_FULL =
  "Aggiunge «Stampa con PrintDesk» al menu PDF della finestra di stampa del Mac: da ogni app il documento si apre qui, pronto da stampare.";
const ADD = "Aggiungi al menu PDF";
const ADDED = "Nel menu PDF della finestra di stampa c'è «Stampa con PrintDesk».";
const ADD_ERROR = /^Non l'ho aggiunto/;

const main = (page: Page) => page.getByRole("main");
const serviceTitle = (page: Page) => main(page).getByRole("heading", { level: 3, name: SERVICE_TITLE, exact: true });
const addButton = (page: Page) => main(page).getByRole("button", { name: ADD, exact: true });
const addedLine = (page: Page) => main(page).getByText(ADDED, { exact: true });

/** La pagina Stampante, con la risposta di pdf_service_installed e l'errore di install_pdf_service */
async function openPrinterPage(page: Page, service: { installed: boolean; error?: CommandError }) {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await page.evaluate((s) => {
    window.__e2e.pdfService = { installed: s.installed, error: s.error ?? null };
  }, service);
  await goTo(page, "Stampante");
  await expect(main(page).getByRole("heading", { level: 2 })).toHaveText("Pronta.");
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
  // Un solo titolo di livello 2 nella pagina, "Pronta." (e2e/status.spec.ts)
  await expect(main(page).getByRole("heading", { level: 2 })).toHaveCount(1);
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
