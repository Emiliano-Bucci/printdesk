// I file che arrivano dal Mac (lotto 6, T6), nell'editor: il documento arrivato
// si stampa, e se l'editor non può aprirlo (una stampa in corso, un ritaglio
// non salvato) lo tiene da parte e lo apre dopo. Gli arrivi dalle pagine
// dell'app e il menu PDF della pagina Stampante sono in
// e2e/incoming-scrivania.spec.ts.
//
// Il finto backend (src/e2e/mockBackend.ts): `__e2e.incoming` è la coda,
// `__e2e.deliver(files)` la riempie e manda l'evento (mockIPC con
// `shouldMockEvents`). take_opened_documents risponde con la busta di
// read_document (`name` vuoto) e svuota la coda.
import type { Page } from "@playwright/test";
import type { IncomingFile, SavedPages } from "../src/e2e/mockBackend";
import {
  A4_300DPI,
  backend,
  editorTitle,
  goTo,
  expect,
  makePdf,
  openApp,
  openPrint,
  printButton,
  sentPages,
  holdJobs,
  test,
  zoneWord,
} from "./fixtures";
import { cropButton, cropHeading, cropPanel, cropSize, openCrop } from "./aiuti/ritaglio";
import { editorClose } from "./aiuti/editor";
import { CASA, remember, STUDIO } from "./aiuti/stampanti";
import { firstSheetWaiting, rejectSheet, runTitle } from "./aiuti/stampa";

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

// ——— La stampa ———

const finished = (page: Page) => expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
const firstPageWaiting = (page: Page) => firstSheetWaiting(page);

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

/** I pixel per millimetro delle pagine salvate (300 dpi) */
const PX_PER_MM = 300 / 25.4;

/** Ritaglia in un quadrato (1:1) la pagina mostrata e applica: restituisce le misure in mm */
async function cropSquare(page: Page) {
  await openCrop(page);
  await cropPanel(page).getByRole("button", { name: "1:1", exact: true }).click();
  await expect
    .poll(async () => {
      const s = await cropSize(page);
      return Math.abs(s.width - s.height);
    })
    .toBeLessThanOrEqual(1);
  const size = await cropSize(page);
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

// ——— T6/AC2 ———

// T6/AC2
test("arrivo-e-stampa: Stampa sul documento arrivato manda a print_page le sue 3 pagine", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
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
  await expect(page.getByRole("main").getByText("3 pagine, A4, dal Mac", { exact: true })).toBeVisible();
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
  await editorClose(page).click();
  const question = page.getByRole("alertdialog", { name: "Chiudere senza salvare?" });
  await expect(question).toHaveAccessibleDescription("Il ritaglio non è salvato: chiudendo si perde. Il documento di partenza resta com'è.");
  await question.getByRole("button", { name: "Chiudi senza salvare", exact: true }).click();

  await expectArrivedOpened(page);
  expect(await callsOf(page, "save_pages"), "chiudere non salva").toBe(0);
});

// T6/AC7
test("arrivo-dopo-il-salvataggio: «Apri il documento arrivato» chiede, Annulla tiene il ritaglio e la conferma lo apre", async ({ page }) => {
  await arrivalWithUnsavedCrop(page);
  await openArrived(page).click();
  const question = page.getByRole("alertdialog", { name: "Aprire il documento arrivato?" });
  await expect(question).toHaveAccessibleDescription("Il ritaglio non è salvato: aprendo l'altro documento si perde.");
  await question.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(question).toHaveCount(0);
  await expect(openArrived(page)).toBeFocused();
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await openArrived(page).click();
  await question.getByRole("button", { name: "Apri senza salvare", exact: true }).click();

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

// Con la stampante tolta se ne va anche il documento tenuto per riprendere: il suo ritaglio non ferma più chi arriva
test("arrivo-dopo-aver-tolto-la-stampante: scartata la stampa a metà, il documento arrivato si apre", async ({ page }) => {
  await remember(page, CASA, STUDIO);
  await openPrint(page, { scenario: "stampanti-tre", savedPrinter: false });
  await cropSquare(page);
  await rejectSheet(page, 2);
  await printButton(page).click();
  await expect(runTitle(page, "Stampa non riuscita")).toBeVisible({ timeout: 15_000 });
  await editorClose(page).click();
  await goTo(page, "Stampanti");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: /^Togli / }).click();
  await expect(main.getByRole("alertdialog")).toContainText("La stampa rimasta a metà non si potrà più riprendere.");
  await main.getByRole("alertdialog").getByRole("button", { name: "Togli", exact: true }).click();
  await deliver(page, [bolletta()]);
  await expectArrivedOpened(page);
});
