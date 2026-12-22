// Ristampa così e Cambia e stampa, da Documenti (T5). Scenario
// "documenti-stampe" (src/e2e/scenarios/archive.ts): le 24 scansioni di
// "documenti" più 4 stampe. La copia del file di una stampa, che il finto
// backend tiene vuota, e il suo impostazioni.json si scrivono qui, prima di
// sceglierla: document_file e print_settings restituiscono questi.
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { PRINTS } from "../src/e2e/scenarios";
import type { PrintRecord } from "../src/lib/printRecord";
import type { PrintSettings } from "../src/lib/printOptions";
import {
  backend,
  choosePages,
  docCard,
  docPanel,
  editorTitle,
  expect,
  goTo,
  holdJobs,
  makePdf,
  navItem,
  openApp,
  openMoreOptions,
  openPrint,
  printButton,
  sentPages,
  setScenario,
  sheetsBox,
  test,
  zoneWord,
} from "./fixtures";
import { firstSheetWaiting } from "./aiuti/stampa";

/** relazione.pdf (3 pagine) e foto-mare.jpg (una foto 10 × 15 senza bordi) */
const RELAZIONE = PRINTS[0].entry;
const FOTO_MARE = PRINTS[2];
const PDF = makePdf(3);
const JPEG = readFileSync(new URL("../src/e2e/scan-preview.jpg", import.meta.url));

const SETTINGS_KEY = "printdesk.printSettings";
const STALE = "Alcune impostazioni non ci sono più: le ho cambiate";
const REOPEN_ERROR = "Non riesco a riaprire questa stampa";

/** Le impostazioni globali di partenza, diverse da quelle delle stampe qui sotto */
const GLOBAL: PrintSettings = {
  media: "iso_a4_210x297mm",
  mediaType: "stationery",
  quality: "normal",
  color: true,
  copies: 1,
  borderless: false,
  duplex: false,
};

/** Una stampa di relazione.pdf con tutto diverso dal solito: A5, carta opaca, alta, bianco e nero */
const A5_MATTE: PrintSettings = {
  media: "iso_a5_148x210mm",
  mediaType: "com.hp.specialty-matte",
  quality: "high",
  color: false,
  copies: 2,
  borderless: false,
  duplex: false,
};

const record = (patch: Partial<PrintRecord>): PrintRecord => ({
  version: 1,
  settings: A5_MATTE,
  pages: 3,
  order: [3, 1],
  fit: "fit",
  turns: {},
  duplex: null,
  ...patch,
});

const panelButton = (page: Page, name: string) => docPanel(page).getByRole("button", { name, exact: true });
const main = (page: Page) => page.getByRole("main");
const finished = (page: Page) => expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
/** I nomi dei lavori senza il nome del file e il riferimento della stampa */
const sentNames = async (page: Page) => (await sentPages(page)).map((p) => p.jobName.replace(/^relazione\.pdf · | · #[0-9a-f]{4}$/g, ""));
const printCalls = async (page: Page) => (await backend(page, "calls")).filter((c) => c.cmd === "print_page");
const globalSettings = (page: Page) => page.evaluate((key) => localStorage.getItem(key), SETTINGS_KEY);

/** Le impostazioni globali salvate prima dell'avvio, come dopo una stampa di ieri */
async function saveGlobal(page: Page) {
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [SETTINGS_KEY, JSON.stringify(GLOBAL)] as const);
}

/** Scrive nel finto backend la copia del file e l'impostazioni.json di una stampa */
async function storePrint(page: Page, id: string, settings: object, file: Buffer) {
  await page.evaluate(
    ([id, text, bytes]) => {
      const print = window.__e2e.prints[id];
      print.settings = text;
      print.file = new Uint8Array(bytes);
    },
    [id, JSON.stringify(settings, null, 2), [...file]] as const,
  );
}

/** L'app nello scenario con le stampe, la stampante pronta, in Documenti */
async function openDocuments(page: Page) {
  await openApp(page, { scenario: "documenti-stampe" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  await goTo(page, "Documenti");
}

/** Sceglie una stampa e aspetta le sue impostazioni nel pannello */
async function choosePrint(page: Page, title: string) {
  await docCard(page, title).click();
  await expect(docPanel(page).getByRole("heading", { name: title, level: 3 })).toBeVisible();
  await expect(docPanel(page).locator("dl")).toBeVisible();
}

/**
 * Le capacità della stampante sono lette: il formato si sceglie. Dal T13 il
 * formato sta nel menu Carta del pannello, che si apre qui
 */
const capsRead = async (page: Page) => {
  await openMoreOptions(page);
  await expect(main(page).getByRole("combobox", { name: "Formato" })).toBeEnabled({ timeout: 10_000 });
};

/** Il tempo in cui una stampa partita da sola avrebbe già chiamato print_page */
const AUTO_START_GRACE_MS = 1_000;

test("cambia-e-stampa: l'editor si apre con il file salvato e con impostazioni, pagine, ordine, adattamento e rotazioni della stampa", async ({
  page,
}) => {
  await saveGlobal(page);
  await openDocuments(page);
  const saved = record({ settings: { ...A5_MATTE, copies: 3 }, fit: "fill", turns: { "3": 1 } });
  await storePrint(page, RELAZIONE.id, saved, PDF);
  await choosePrint(page, "relazione.pdf");

  await expect(panelButton(page, "Cambia e stampa")).toBeEnabled();
  await panelButton(page, "Cambia e stampa").click();

  // Il file di document_file, con il suo nome: un PDF di 3 pagine
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect(main(page).getByText(/^3 pagine, .*dal Mac$/)).toBeVisible({ timeout: 10_000 });
  expect((await backend(page, "calls")).filter((c) => c.cmd === "document_file").map((c) => (c.args as { id?: unknown }).id)).toContain(
    RELAZIONE.id,
  );
  await capsRead(page);

  // Pagine e ordine: 3 e poi 1, la 2 esclusa
  const rows = main(page).getByRole("region", { name: "Pagine" }).getByRole("listitem");
  await expect(rows).toHaveText(["3", "1", "2 · esclusa"]);
  // Copie, colore e carta della stampa, non quelle globali
  await expect(sheetsBox(page)).toHaveText("3 copie di 2 pagine, solo fronte, in bianco e nero: 6 fogli A5. Le copie escono già in ordine (3, 1, 3, 1).");
  await expect(main(page).getByRole("group", { name: "Colore" }).getByRole("button", { name: "Bianco e nero" })).toHaveAttribute("aria-pressed", "true");
  await expect(main(page).getByRole("combobox", { name: "Formato" })).toHaveValue("iso_a5_148x210mm");
  await expect(main(page).getByRole("combobox", { name: "Tipo" })).toHaveValue("com.hp.specialty-matte");
  await openMoreOptions(page);
  await expect(main(page).getByRole("group", { name: "Qualità" }).getByRole("button", { name: "Alta" })).toHaveAttribute("aria-pressed", "true");
  // Adattamento della stampa
  const fits = page.getByRole("toolbar", { name: "Pagina sul foglio" }).getByRole("group", { name: "Come sta la pagina sul foglio" });
  await expect(fits.getByRole("button", { name: "Riempi" })).toHaveAttribute("aria-pressed", "true");
  await expect(printButton(page)).toHaveText("Stampa 2 pagine × 3");

  // Cambia e stampa non parte da solo
  await page.waitForTimeout(AUTO_START_GRACE_MS);
  expect(await printCalls(page)).toEqual([]);

  // Stampata così, la nuova stampa archiviata ha le stesse scelte, rotazioni comprese
  const before = (await backend(page, "archive")).length;
  await printButton(page).click();
  await finished(page);
  expect(await sentNames(page)).toEqual([
    "pagina 3 di 3 · copia 1 di 3",
    "pagina 1 di 3 · copia 1 di 3",
    "pagina 3 di 3 · copia 2 di 3",
    "pagina 1 di 3 · copia 2 di 3",
    "pagina 3 di 3 · copia 3 di 3",
    "pagina 1 di 3 · copia 3 di 3",
  ]);
  await expect.poll(async () => (await backend(page, "archive")).length, { timeout: 10_000 }).toBe(before + 1);
  const [newest] = await backend(page, "archive");
  expect(newest.kind).toBe("print");
  const prints = await backend(page, "prints");
  expect(JSON.parse(prints[newest.id].settings)).toMatchObject({
    settings: saved.settings,
    pages: 3,
    order: [3, 1],
    fit: "fill",
    turns: { "3": 1 },
  });
});

test("ristampa: l'editor si apre e la stampa parte da sola, con le opzioni e i fogli della stampa archiviata", async ({ page }) => {
  await openDocuments(page);
  await storePrint(page, RELAZIONE.id, record({}), PDF);
  await choosePrint(page, "relazione.pdf");

  await expect(panelButton(page, "Ristampa così")).toBeEnabled();
  await panelButton(page, "Ristampa così").click();
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();

  // Nessun clic su Stampa: 2 pagine × 2 copie, cioè 4 fogli come la stampa archiviata
  await expect.poll(async () => (await sentPages(page)).length, { timeout: 15_000 }).toBe(4);
  await finished(page);
  const sent = await sentPages(page);
  expect(sent).toHaveLength(4);
  for (const p of sent) {
    expect(p.options).toMatchObject({
      widthHmm: 14800,
      heightHmm: 21000,
      mediaType: "com.hp.specialty-matte",
      quality: "high",
      color: false,
      borderless: false,
    });
  }
  expect(await sentNames(page)).toEqual([
    "pagina 3 di 3 · copia 1 di 2",
    "pagina 1 di 3 · copia 1 di 2",
    "pagina 3 di 3 · copia 2 di 2",
    "pagina 1 di 3 · copia 2 di 2",
  ]);
});

test("ristampa: senza bordi salvato e utile su questa stampante, la stampa parte dopo aver letto le carte senza bordi", async ({ page }) => {
  await openDocuments(page);
  // La stampante stampa il 10 × 15 senza bordi (capacità ancora da leggere: si leggono nell'editor)
  await setScenario(page, "foto-senza-bordi");
  await storePrint(page, FOTO_MARE.entry.id, FOTO_MARE.record, JPEG);
  await choosePrint(page, "foto-mare.jpg");

  await expect(panelButton(page, "Ristampa così")).toBeEnabled();
  await panelButton(page, "Ristampa così").click();
  await expect(editorTitle(page, "foto-mare.jpg")).toBeVisible();

  await expect.poll(async () => (await sentPages(page)).length, { timeout: 15_000 }).toBe(1);
  await finished(page);
  const sent = await sentPages(page);
  expect(sent).toHaveLength(1);
  expect(sent[0].options).toMatchObject({
    widthHmm: 10000,
    heightHmm: 15000,
    mediaType: "photographic-glossy",
    quality: "high",
    color: true,
    borderless: true,
  });
  // Prima le carte senza bordi, poi la pagina
  const cmds = (await backend(page, "calls")).map((c) => c.cmd);
  expect(cmds.indexOf("printer_borderless")).toBeGreaterThanOrEqual(0);
  expect(cmds.indexOf("printer_borderless")).toBeLessThan(cmds.indexOf("print_page"));
});

test("ristampa-non-parte-da-sola: un'impostazione che la stampante non offre più apre l'editor fermo, con l'avviso", async ({ page }) => {
  await openDocuments(page);
  // Legal: la stampante di oggi non ce l'ha
  const legal = record({ settings: { ...GLOBAL, media: "na_legal_8.5x14in" }, order: [1, 2, 3] });
  await storePrint(page, RELAZIONE.id, legal, PDF);
  await choosePrint(page, "relazione.pdf");

  await expect(panelButton(page, "Ristampa così")).toBeEnabled();
  await panelButton(page, "Ristampa così").click();
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await capsRead(page);
  await expect(main(page).getByText(STALE).first()).toBeVisible();

  await page.waitForTimeout(AUTO_START_GRACE_MS);
  expect(await printCalls(page)).toEqual([]);
  // Si stampa a mano, dopo aver controllato
  await expect(printButton(page)).toBeEnabled();
});

test("cambia-e-stampa: con le pagine da scegliere la riga riassunta cambiata è ambra", async ({ page }) => {
  await openDocuments(page);
  // Legal: la stampante di oggi non ce l'ha
  await storePrint(page, RELAZIONE.id, record({ settings: { ...GLOBAL, media: "na_legal_8.5x14in" }, order: [1, 2, 3] }), PDF);
  await choosePrint(page, "relazione.pdf");
  await panelButton(page, "Cambia e stampa").click();
  await expect(main(page).getByText(STALE)).toBeVisible({ timeout: 10_000 });
  await choosePages(page, "1-2");
  const folded = main(page).getByRole("button", { name: /^Colore, carta, margini/ });
  // Il colore vero della fascia ambra (band.ambra), non solo il segno sulla riga
  await expect(folded).toHaveCSS("background-color", "rgb(255, 248, 232)");
});

test("cambia-e-stampa: se cambiano solo le pagine l'avviso non dice di aver cambiato le impostazioni", async ({ page }) => {
  await openDocuments(page);
  // Il record parla di quattro pagine, il file ne ha tre
  await storePrint(page, RELAZIONE.id, record({ settings: GLOBAL, pages: 4, order: [1, 2, 3, 4] }), PDF);
  await choosePrint(page, "relazione.pdf");
  await panelButton(page, "Cambia e stampa").click();
  await expect(main(page).getByText("Alcune impostazioni non sono più disponibili: controlla prima di stampare")).toBeVisible({ timeout: 10_000 });
  await expect(main(page).getByText(STALE)).toHaveCount(0);
});

test("cambia-e-stampa: le righe che la stampante ha fatto cambiare restano evidenziate finché non si toccano", async ({ page }) => {
  await openDocuments(page);
  // La foto salvata era 10×15 in qualità alta: questa stampante non ha né l'una né l'altra
  await setScenario(page, "senza-10x15");
  await storePrint(page, FOTO_MARE.entry.id, FOTO_MARE.record, JPEG);
  await choosePrint(page, "foto-mare.jpg");
  await panelButton(page, "Cambia e stampa").click();
  await expect(main(page).getByText(STALE)).toBeVisible({ timeout: 10_000 });
  const changed = main(page).locator("[data-changed]");
  await expect(changed).toHaveCount(2);
  await expect(changed.nth(0)).toContainText("Carta");
  await expect(changed.nth(1)).toContainText("Qualità");

  // Toccata una riga resta l'altra, con l'avviso
  await main(page).getByRole("group", { name: "Qualità" }).getByRole("button", { name: "Bozza" }).click();
  await expect(changed).toHaveCount(1);
  await expect(changed).toContainText("Carta");
  await expect(main(page).getByText(STALE)).toBeVisible();
  // Una riga che non era cambiata non conta
  await main(page).getByRole("button", { name: "Una copia in più" }).click();
  await expect(changed).toHaveCount(1);

  await main(page).getByRole("button", { name: /^Carta\b/ }).click();
  await main(page).getByRole("combobox", { name: "Formato" }).selectOption("iso_a5_148x210mm");
  await expect(changed).toHaveCount(0);
  await expect(main(page).getByText(STALE)).toHaveCount(0);
});

test("ristampa-non-parte-da-sola: con la stampante che non risponde l'editor si apre fermo, col motivo del pulsante Stampa", async ({ page }) => {
  // Prima un file qualunque: le capacità della stampante sono già lette
  await openPrint(page, { scenario: "documenti-stampe" });
  await main(page).getByRole("button", { name: "Chiudi", exact: true }).click();
  await goTo(page, "Documenti");
  await storePrint(page, RELAZIONE.id, record({ settings: GLOBAL, order: [1, 2] }), PDF);
  await choosePrint(page, "relazione.pdf");

  await setScenario(page, "non-risponde");
  await expect(zoneWord(page)).toHaveText("Non risponde", { timeout: 15_000 });

  await expect(panelButton(page, "Ristampa così")).toBeEnabled();
  await panelButton(page, "Ristampa così").click();
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect(main(page).getByText(/^3 pagine, .*dal Mac$/)).toBeVisible({ timeout: 10_000 });
  await expect(printButton(page)).toBeDisabled();
  await expect(sheetsBox(page)).toContainText("La stampante non risponde");
  // Le impostazioni ci sono tutte: niente avviso
  await expect(main(page).getByText(STALE)).toHaveCount(0);

  await page.waitForTimeout(AUTO_START_GRACE_MS);
  expect(await printCalls(page)).toEqual([]);
});

test("ristampa-spenta-durante-una-stampa: Ristampa così e Cambia e stampa spenti finché la stampa non finisce", async ({ page }) => {
  await openPrint(page, { scenario: "documenti-stampe" });
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(firstSheetWaiting(page)).toBeVisible({ timeout: 10_000 });

  await goTo(page, "Documenti");
  await choosePrint(page, "relazione.pdf");
  await expect(panelButton(page, "Ristampa così")).toBeDisabled();
  await expect(panelButton(page, "Cambia e stampa")).toBeDisabled();

  // Finita la stampa, si accendono
  await holdJobs(page, false);
  await expect(panelButton(page, "Ristampa così")).toBeEnabled({ timeout: 20_000 });
  await expect(panelButton(page, "Cambia e stampa")).toBeEnabled();
  expect(await sentPages(page)).toHaveLength(3);
});

test("ristampa-non-cambia-le-impostazioni-globali: aperta una stampa, le impostazioni globali restano finché non si cambia qualcosa", async ({
  page,
}) => {
  await saveGlobal(page);
  await openDocuments(page);
  await storePrint(page, RELAZIONE.id, record({ settings: { ...A5_MATTE, copies: 3 } }), PDF);
  await choosePrint(page, "relazione.pdf");

  await expect(panelButton(page, "Cambia e stampa")).toBeEnabled();
  await panelButton(page, "Cambia e stampa").click();
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  // L'editor mostra le impostazioni della stampa… Prima le pagine: quando arrivano, le righe della carta si richiudono nel riassunto
  await expect(sheetsBox(page)).toContainText("3 copie di 2 pagine");
  await capsRead(page);
  await expect(main(page).getByRole("combobox", { name: "Formato" })).toHaveValue("iso_a5_148x210mm");
  // …e quelle globali restano le stesse
  expect(JSON.parse((await globalSettings(page)) ?? "null")).toEqual(GLOBAL);

  // Una copia in più: da qui valgono come globali, quelle della stampa con il cambio
  await main(page).getByRole("button", { name: "Una copia in più" }).click();
  await expect(sheetsBox(page)).toContainText("4 copie di 2 pagine");
  await expect.poll(async () => JSON.parse((await globalSettings(page)) ?? "null")).toEqual({ ...A5_MATTE, copies: 4 });
});

test("ristampa-errore: document_file fallisce, si resta in Documenti con l'avviso", async ({ page }) => {
  await openDocuments(page);
  await storePrint(page, RELAZIONE.id, record({}), PDF);
  await choosePrint(page, "relazione.pdf");
  await page.evaluate((id) => window.__e2e.brokenDocumentFiles.push(id), RELAZIONE.id);

  await expect(panelButton(page, "Ristampa così")).toBeEnabled();
  await panelButton(page, "Ristampa così").click();
  await expect(page.getByRole("alert").filter({ hasText: REOPEN_ERROR })).toBeVisible({ timeout: 10_000 });
  await expect(navItem(page, "Documenti")).toHaveAttribute("aria-current", "page");
  await expect(docPanel(page).getByRole("heading", { name: "relazione.pdf", level: 3 })).toBeVisible();
  await expect(editorTitle(page, "relazione.pdf")).toHaveCount(0);
  expect((await backend(page, "calls")).some((c) => c.cmd === "document_file")).toBe(true);
  expect(await printCalls(page)).toEqual([]);
});

test("ristampa-errore: print_settings fallisce, si resta in Documenti con l'avviso", async ({ page }) => {
  await openDocuments(page);
  await storePrint(page, RELAZIONE.id, record({}), PDF);
  await choosePrint(page, "relazione.pdf");
  // Il pannello le ha già lette; alla riapertura non si leggono più
  await page.evaluate((id) => window.__e2e.brokenPrintSettings.push(id), RELAZIONE.id);

  await expect(panelButton(page, "Cambia e stampa")).toBeEnabled();
  await panelButton(page, "Cambia e stampa").click();
  await expect(page.getByRole("alert").filter({ hasText: REOPEN_ERROR })).toBeVisible({ timeout: 10_000 });
  await expect(navItem(page, "Documenti")).toHaveAttribute("aria-current", "page");
  await expect(docPanel(page).getByRole("heading", { name: "relazione.pdf", level: 3 })).toBeVisible();
  await expect(editorTitle(page, "relazione.pdf")).toHaveCount(0);
  expect(await printCalls(page)).toEqual([]);
});
