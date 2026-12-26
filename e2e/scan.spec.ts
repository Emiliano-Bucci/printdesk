// Scansione nell'editor in modalità scansione (lotto 4, T6: la schermata
// Scansione non c'è più, il riquadro Scansiona apre l'editor): dal vetro e
// dall'alimentatore, con l'avanzamento che arriva sul Channel di start_scan e
// le pagine nella colonna. Ogni scansione è temporanea: niente in Documenti
// finché non si salva (T7). Le pagine una alla volta, l'alimentatore vuoto o
// inceppato e "Ferma la scansione" dal vetro sono in e2e/scan-multi.spec.ts.
import type { Page } from "@playwright/test";
import type { CommandError } from "../src/api";
import { anotherPageButton, jamAfterTwo, openScanMode, scanBand, scanGlassPages, scanPageLabels, secondPageUnderway } from "./aiuti/scansione";
import { giraPagina, pagineUscite, quarti, ritagliaPagina, tieniBuste } from "./aiuti/salva";
import { leggibilita } from "./contrasto";
import {
  backend,
  docCards,
  editorTitle,
  expect,
  expectBackendHealthy,
  expectNoLayoutShift,
  goTo,
  holdJobs,
  openSection,
  setScenario,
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
  await expect(statusLine(page)).toHaveText("Metti il foglio sul vetro a faccia in giù, contro l'angolo con la freccia.");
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
  // Finita la scansione si può di nuovo aggiungere o cambiare stampante
  await goTo(page, "Stampanti");
  const change = page.getByRole("button", { name: "Aggiungi stampante" });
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
  await expect(statusLine(page)).toHaveText("Metti il foglio sul vetro a faccia in giù, contro l'angolo con la freccia.");
  await expectNoLayoutShift(page);
});

// ——— T17: la scansione come le tavole cp/scansione, -incorso, -piupagine e -alimentatore ———

const main = (page: Page) => page.getByRole("main");
const preview = (page: Page) => page.getByRole("region", { name: "Anteprima" });
const deleteButton = (page: Page) => preview(page).getByRole("button", { name: "Elimina pagina", exact: true });
/** L'avviso di Documenti, con la pagina eliminata e Annulla */
const undoNotice = (page: Page) => page.getByRole("status").filter({ hasText: /eliminat[ae]/ });
const undoButton = (page: Page) => undoNotice(page).getByRole("button", { name: "Annulla", exact: true });
const doneButton = (page: Page, text: string) => scanPanel(page).getByRole("button", { name: text, exact: true });

test("scansione: pronta", async ({ page }) => {
  await openScanMode(page);
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  await expect(main(page).getByText("Dal vetro", { exact: true })).toBeVisible();
  // Al centro il vetro disegnato, con cosa fare sotto
  await expect(main(page).locator("[data-scan-glass]")).toBeVisible();
  await expect(main(page).getByText("Metti il foglio sul vetro a faccia in giù, contro l'angolo con la freccia.", { exact: true })).toBeVisible();
  for (const label of ["Da dove", "Colore", "Qualità"]) await expect(scanPanel(page).getByText(label, { exact: true })).toBeVisible();
  await expect(scanPanel(page).getByText("300 dpi", { exact: true })).toBeVisible();
  await choose(page, "Qualità", "Foto");
  await expect(scanPanel(page).getByText("600 dpi", { exact: true })).toBeVisible();
  await expect(scanBand(page)).toHaveCount(0);

  // Dall'alimentatore non c'è un angolo dove mettere il foglio: cambiano disegno e testo
  await choose(page, "Da dove", "Alimentatore");
  await expect(main(page).locator("[data-scan-glass]")).toHaveCount(0);
  await expect(main(page).getByText("Fogli pronti nell'alimentatore.", { exact: true })).toBeVisible();
});

test("scansione: in corso", async ({ page }) => {
  await secondPageUnderway(page);
  await expect(main(page).getByText("Scansiono la pagina 2", { exact: true })).toBeVisible();
  await expect(main(page).getByText("Circa 8 secondi", { exact: true })).toBeVisible();
  await expect(main(page).getByText("Dal vetro, 1 pagina pronta, la 2ª in corso", { exact: true })).toBeVisible();
  // La pagina si riempie fin dov'è arrivata la linea
  const sheet = main(page).getByRole("progressbar", { name: "Pagina 2" });
  await expect(sheet).toHaveAttribute("aria-valuenow", "58");
  const [box, light] = [await sheet.boundingBox(), await sheet.locator("[data-scan-light]").boundingBox()];
  expect((light!.y - box!.y) / box!.height).toBeCloseTo(0.58, 1);
  // Nel pannello resta solo il pulsante per fermarla
  await expect(stopButton(page)).toBeEnabled();
  await expect(anotherButton(page)).toHaveCount(0);
  await expect(scanPanel(page).getByRole("button", { name: /^Fatto:/ })).toHaveCount(0);

  await page.clock.runFor(1_000);
  await expect(main(page).getByText("Circa 7 secondi", { exact: true })).toBeVisible();
});

test("scansione: più pagine", async ({ page }) => {
  await openScanMode(page);
  await scanGlassPages(page, 3);
  await expect(main(page).getByText("Dal vetro, 3 pagine", { exact: true })).toBeVisible();
  await expect(preview(page).getByText("Pagina 3 di 3", { exact: true })).toBeVisible();
  // In scansione non c'è un foglio su cui adattare la pagina
  await expect(preview(page).getByRole("group", { name: "Come sta la pagina sul foglio" })).toHaveCount(0);
  await expect(statusLine(page)).toHaveText("Metti il foglio successivo sul vetro e premi Un'altra pagina.");
  await expect(anotherButton(page)).toBeEnabled();
  await expect(doneButton(page, "Fatto: 3 pagine in un PDF")).toBeEnabled();
});

test("scansione: elimina pagina — toglie quella che si vede, le altre restano e Fatto salva solo loro", async ({ page }) => {
  await openScanMode(page);
  await scanGlassPages(page, 3);
  await column(page).getByRole("button", { name: "Mostra la pagina 2" }).click();
  await expect(preview(page).getByText("Pagina 2 di 3", { exact: true })).toBeVisible();
  await deleteButton(page).click();
  // I numeri sono i posti, come nel PDF che uscirà: anche per chi usa il lettore di schermo
  await expect(scanPageLabels(page)).toHaveText(["1", "2"]);
  await expect(column(page).getByRole("button", { name: /^Mostra la pagina/ })).toHaveCount(2);
  await expect(column(page).getByRole("button", { name: "Mostra la pagina 2" })).toHaveAttribute("aria-current", "true");
  // Si vede la pagina che ha preso il suo posto
  await expect(preview(page).getByText("Pagina 2 di 2", { exact: true })).toBeVisible();
  await expect(main(page).getByText("Dal vetro, 2 pagine", { exact: true })).toBeVisible();

  // Una pagina arrivata dopo si aggiunge in fondo, e quella tolta non torna
  await holdJobs(page, true);
  await anotherPageButton(page).click();
  await expect(scanPageLabels(page)).toHaveText(["1", "2", "3 · in corso"]);
  await expect(main(page).getByText("Scansiono la pagina 3", { exact: true })).toBeVisible();
  await expect(main(page).getByText("Dal vetro, 2 pagine pronte, la 3ª in corso", { exact: true })).toBeVisible();
  await holdJobs(page, false);
  await expect(scanPageLabels(page)).toHaveText(["1", "2", "3"], { timeout: 10_000 });
  await expect(preview(page).getByText("Pagina 3 di 3", { exact: true })).toBeVisible();
  // Riordinata: l'ultima arrivata prima di quella che la precedeva
  await column(page).getByRole("button", { name: "Sposta la pagina 3" }).press("ArrowUp");
  await expect(column(page).getByText("Pagina 3 spostata al posto 2 di 3: ora è la pagina 2.")).toBeAttached();
  await expect(scanPageLabels(page)).toHaveText(["1", "2", "3"]);

  await doneButton(page, "Fatto: 3 pagine in un PDF").click();
  await expect.poll(async () => (await backend(page, "savedPages")).length, { timeout: 20_000 }).toBe(1);
  // Ogni pagina del finto backend è un po' più larga di quella prima: la prima, la quarta e la terza scansionate
  const widths = (await backend(page, "savedPages"))[0].pages.map((p) => p.width);
  expect(widths).toHaveLength(3);
  expect(widths[1]).toBeGreaterThan(widths[2]);
  expect(widths[2]).toBeGreaterThan(widths[0]);

  // Aperto resta il PDF salvato: la pagina tolta non torna nella stampa né in Salva
  await expect(editorTitle(page, (await backend(page, "savedPages"))[0].name)).toBeVisible({ timeout: 10_000 });
  await expect(column(page).getByRole("button", { name: /^Mostra la pagina/ })).toHaveCount(3, { timeout: 10_000 });
  await expect(main(page).getByRole("button", { name: "Stampa 3 pagine", exact: true })).toBeVisible({ timeout: 10_000 });
});

test("scansione: elimina pagina — tolta l'unica pagina si riparte dalla colonna vuota", async ({ page }) => {
  await openScanMode(page);
  await scanGlassPages(page, 1);
  await deleteButton(page).click();
  await expect(scanPageLabels(page)).toHaveCount(0);
  // Il pulsante premuto non c'è più: il fuoco va su Scansiona, e l'avviso lo annuncia
  await expect(scanButton(page)).toBeFocused();
  await expect(undoNotice(page)).toContainText("Pagina 1 eliminata");
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  await expect(scanButton(page)).toBeEnabled();
  await scanGlassPages(page, 1);
});

test("scansione: alimentatore inceppato", async ({ page }) => {
  await jamAfterTwo(page);
  await expect(scanBand(page)).toHaveAttribute("data-tone", "ambra");
  await expect(scanBand(page)).toContainText("Sono arrivate 2 pagine");
  await expect(scanBand(page)).toContainText(
    "Il foglio 3 si è inceppato. Toglilo, rimetti i fogli che mancano e continua: le pagine si aggiungono in fondo.",
  );
  await expect(main(page).getByText("Dall'alimentatore, 2 pagine", { exact: true })).toBeVisible();
  await expect(doneButton(page, "Fatto: 2 pagine in un PDF")).toBeEnabled();

  // Continua: le pagine nuove vanno in fondo, quelle di prima restano
  await setScenario(page, "pronta");
  await scanPanel(page).getByRole("button", { name: "Continua dall'alimentatore", exact: true }).click();
  await expect(scanPageLabels(page)).toHaveText(["1", "2", "3", "4", "5"], { timeout: 10_000 });
  await expect(scanBand(page)).toHaveCount(0);
  await expect(anotherButton(page)).toBeEnabled({ timeout: 10_000 });
});

test("scansione: gli altri messaggi", async ({ page }) => {
  test.setTimeout(60_000);
  // Lo scanner non si trova: la fascia ha il pulsante per cercarlo
  await openSection(page, "Scansione", { scenario: "scanner-assente" });
  await expect(scanBand(page)).toHaveAttribute("data-tone", "rosso", { timeout: 15_000 });
  await expect(scanBand(page)).toContainText("Non trovo lo scanner");
  await expect(scanButton(page)).toBeDisabled();
  // Le scelte non servono finché non c'è: righe spente
  for (const [group, name] of [["Da dove", "Vetro"], ["Colore", "Grigi"], ["Qualità", "Foto"]]) await expect(option(page, group, name)).toBeDisabled();
  const searchAgain = scanBand(page).getByRole("button", { name: "Cerca di nuovo lo scanner" });
  // Un tentativo non riuscito non toglie il pulsante, nemmeno mentre cerca
  const searches = await callsOf(page, "find_scanner");
  await searchAgain.click();
  await expect(searchAgain).toBeVisible();
  await expect.poll(() => callsOf(page, "find_scanner")).toBe(searches + 1);
  await expect(searchAgain).toBeEnabled({ timeout: 15_000 });
  await expect(scanBand(page)).toContainText("Non trovo lo scanner");
  await setScenario(page, "pronta");
  await searchAgain.click();
  await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
  await expect(scanBand(page)).toHaveCount(0);

  // Una scansione che non parte o non si salva: i testi di oggi, e Scansiona per riprovare
  const cases: [CommandError, "ambra" | "rosso", string][] = [
    [{ kind: "busy", message: "occupata" }, "ambra", "La stampante è occupata. Riprova tra qualche secondo."],
    [{ kind: "printing", message: "in stampa" }, "ambra", "La stampante sta stampando: la scansione può partire quando ha finito."],
    [
      { kind: "maintenance", message: "manutenzione" },
      "ambra",
      "La stampante sta facendo la manutenzione: la scansione può partire quando ha finito.",
    ],
    [
      { kind: "storage", message: "impossibile conservare la pagina: disco pieno" },
      "rosso",
      "Impossibile conservare la pagina: disco pieno. Controlla lo spazio sul Mac.",
    ],
    [{ kind: "archive", message: "permesso negato" }, "rosso", "Scansione non salvata: permesso negato."],
  ];
  for (const [error, tone, text] of cases) {
    await page.evaluate((e) => {
      window.__e2e.scanSaveError = e;
    }, error);
    await scanButton(page).click();
    await expect(scanBand(page)).toHaveText(text, { timeout: 10_000 });
    await expect(scanBand(page)).toHaveAttribute("data-tone", tone);
    await expect(scanButton(page)).toBeEnabled();
  }
});

test("scansione: lo scanner sparisce a metà — Cerca di nuovo resta finché non si trova", async ({ page }) => {
  test.setTimeout(60_000);
  await openScanMode(page);
  await scanGlassPages(page, 1);
  await setScenario(page, "scanner-assente");
  await anotherPageButton(page).click();
  const searchAgain = scanBand(page).getByRole("button", { name: "Cerca di nuovo lo scanner" });
  await expect(searchAgain).toBeVisible({ timeout: 10_000 });
  await searchAgain.click();
  await expect(searchAgain).toBeVisible();
  await expect(searchAgain).toBeEnabled({ timeout: 15_000 });
  // La pagina arrivata resta, e si può salvare
  await expect(scanPageLabels(page)).toHaveText(["1"]);
  // Un errore di Fatto si vede lo stesso, con il pulsante per cercare lo scanner
  await page.evaluate(() => {
    window.__e2e.savePagesError = { kind: "archive", message: "spazio esaurito sul disco" };
  });
  await doneButton(page, "Fatto: 1 pagina in un PDF").click();
  await expect(scanBand(page)).toContainText("spazio esaurito sul disco", { timeout: 20_000 });
  await expect(searchAgain).toBeEnabled();
  await page.evaluate(() => {
    window.__e2e.savePagesError = null;
  });
  await setScenario(page, "pronta");
  await searchAgain.click();
  await expect(searchAgain).toHaveCount(0, { timeout: 10_000 });
  await expect(anotherPageButton(page)).toBeEnabled();
  // Trovato lo scanner, il prossimo tentativo toglie anche l'errore di Fatto
  await anotherPageButton(page).click();
  await expect(scanPageLabels(page)).toHaveText(["1", "2"], { timeout: 10_000 });
  await expect(scanBand(page)).toHaveCount(0, { timeout: 10_000 });
  await expect(anotherPageButton(page)).toBeEnabled();
});

test("scansione: doppio clic e Invio tenuto premuto non fermano la scansione appena partita", async ({ page }) => {
  await openScanMode(page);
  await holdJobs(page, true);
  // Anche tre clic di fila: il gesto è uno solo
  await scanButton(page).click({ clickCount: 3 });
  await expect(stopButton(page)).toBeEnabled();
  expect(await callsOf(page, "start_scan")).toBe(1);
  expect(await callsOf(page, "cancel_scan"), "il secondo e il terzo clic non fermano").toBe(0);
  // Un clic voluto la ferma subito
  await stopButton(page).click();
  await expect.poll(() => callsOf(page, "cancel_scan")).toBe(1);
  await holdJobs(page, false);
  await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });

  await holdJobs(page, true);
  await scanButton(page).focus();
  for (let i = 0; i < 4; i++) await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(stopButton(page)).toBeEnabled();
  expect(await callsOf(page, "start_scan")).toBe(2);
  expect(await callsOf(page, "cancel_scan"), "la ripetizione del tasto non ferma").toBe(1);
  await expect(stopButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => callsOf(page, "cancel_scan")).toBe(2);
  await holdJobs(page, false);
});

test("scansione: elimina pagina — Annulla la rimette al suo posto, con il ritaglio e la rotazione", async ({ page }) => {
  await openScanMode(page);
  await scanGlassPages(page, 3);
  await column(page).getByRole("button", { name: "Mostra la pagina 2" }).click();
  await preview(page).getByRole("button", { name: "Ritaglia", exact: true }).click();
  await page.getByRole("button", { name: "Applica", exact: true }).click();
  await expect(deleteButton(page)).toBeVisible({ timeout: 10_000 });
  await preview(page).getByRole("button", { name: "Ruota a destra" }).click();
  const thumb = column(page).getByRole("button", { name: "Mostra la pagina 2" });
  const look = async () => {
    await page.mouse.move(400, 700);
    return (await thumb.screenshot()).toString("base64");
  };
  await expect.poll(async () => (await look()) === (await page.waitForTimeout(300), await look())).toBe(true);
  const before = await look();

  await deleteButton(page).click();
  await expect(undoNotice(page)).toContainText("Pagina 2 eliminata");
  await expect(scanPageLabels(page)).toHaveText(["1", "2"]);
  // Si vede la terza scansionata, che ora è la pagina 2: anche nel nome dell'immagine
  await expect(preview(page).getByRole("img", { name: "La pagina 2 sul foglio A4" })).toBeVisible();
  await undoButton(page).click();
  await expect(undoNotice(page)).toHaveCount(0);
  await expect(scanPageLabels(page)).toHaveText(["1", "2", "3"]);
  await expect(preview(page).getByText("Pagina 2 di 3", { exact: true })).toBeVisible();
  await expect.poll(async () => (await look()) === before, { timeout: 10_000 }).toBe(true);
  await expect(doneButton(page, "Fatto: 3 pagine in un PDF")).toBeEnabled();
});

test("scansione: elimina pagina — anche l'ultima si annulla, finché c'è l'avviso", async ({ page }) => {
  await openScanMode(page);
  await scanGlassPages(page, 1);
  await deleteButton(page).click();
  await expect(scanPageLabels(page)).toHaveCount(0);
  await undoButton(page).click();
  await expect(scanPageLabels(page)).toHaveText(["1"]);
  await expect(doneButton(page, "Fatto: 1 pagina in un PDF")).toBeEnabled();

  // Una scansione nuova con l'avviso aperto parte da capo: la pagina eliminata non torna
  await deleteButton(page).click();
  await expect(undoNotice(page)).toBeVisible();
  await scanGlassPages(page, 1);
  await expect(undoNotice(page)).toHaveCount(0);
  await expect(doneButton(page, "Fatto: 1 pagina in un PDF")).toBeEnabled();

  // Passati i 6 secondi l'avviso se ne va, e la pagina con lui
  await deleteButton(page).click();
  await expect(undoNotice(page)).toBeVisible();
  await expect(undoNotice(page)).toHaveCount(0, { timeout: 8_000 });
  await expect(scanPageLabels(page)).toHaveCount(0);
  await scanGlassPages(page, 1);
});

test("scansione: elimina pagina — Fatto con l'avviso aperto la lascia fuori dal PDF", async ({ page }) => {
  await openScanMode(page);
  await scanGlassPages(page, 2);
  await deleteButton(page).click();
  await expect(undoNotice(page)).toBeVisible();
  await doneButton(page, "Fatto: 1 pagina in un PDF").click();
  await expect(undoNotice(page)).toHaveCount(0);
  await expect.poll(async () => (await backend(page, "savedPages")).length, { timeout: 20_000 }).toBe(1);
  expect((await backend(page, "savedPages"))[0].pages).toHaveLength(1);
});

test("scansione: elimina pagina — eliminata l'unica e scansionata un'altra, nel PDF c'è solo la nuova", async ({ page }) => {
  await openScanMode(page);
  await scanGlassPages(page, 1);
  await deleteButton(page).click();
  await expect(undoNotice(page)).toBeVisible();
  await scanGlassPages(page, 1);
  await doneButton(page, "Fatto: 1 pagina in un PDF").click();
  await expect.poll(async () => (await backend(page, "savedPages")).length, { timeout: 20_000 }).toBe(1);
  expect((await backend(page, "savedPages"))[0].pages).toHaveLength(1);
});

test("scansione: Fatto salva le pagine girate come si vedono, al posto in cui stanno", async ({ page }) => {
  // Le stesse due pagine, prima com'erano e poi con la prima capovolta e spostata in fondo
  await openScanMode(page);
  await tieniBuste(page);
  await scanGlassPages(page, 2);
  await doneButton(page, "Fatto: 2 pagine in un PDF").click();
  const before = await pagineUscite(page, 1);

  await openScanMode(page);
  await tieniBuste(page);
  await scanGlassPages(page, 2);
  await giraPagina(page, 1, "destra", 2);
  await column(page).getByRole("button", { name: "Sposta la pagina 2" }).press("ArrowUp");
  await doneButton(page, "Fatto: 2 pagine in un PDF").click();
  const after = await pagineUscite(page, 1);
  expect([quarti(before[1], after[0]), quarti(before[0], after[1])]).toEqual([0, 2]);
});

test("scansione: elimina pagina — salvata ma non riaperta: lo dice, la pagina tolta non torna e niente doppioni", async ({ page }) => {
  await openScanMode(page);
  await scanGlassPages(page, 2);
  await deleteButton(page).click();
  // Il PDF appena salvato non si legge; le scansioni temporanee sì
  await page.evaluate(() => {
    window.__e2e.missingFiles.includes = (id: string) => !id.startsWith("temp-");
  });
  await doneButton(page, "Fatto: 1 pagina in un PDF").click();
  await expect(scanBand(page)).toContainText("La scansione è salvata in Documenti", { timeout: 20_000 });
  await expect(scanBand(page)).toContainText("non riesco a riaprirla");
  // Ancora in scansione, da capo: niente pagine da salvare due volte
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  await expect(scanPageLabels(page)).toHaveCount(0);
  await expect(scanPanel(page).getByRole("button", { name: /^Fatto:/ })).toHaveCount(0);
  expect(await callsOf(page, "save_pages")).toBe(1);
  expect((await backend(page, "archive")).length).toBe(1);
  // Si riparte con una scansione nuova
  await scanGlassPages(page, 1);
  await expect(scanBand(page)).toHaveCount(0);
});

test("scansione: alimentatore inceppato — eliminata una pagina, la fascia col conteggio di prima non resta", async ({ page }) => {
  await jamAfterTwo(page);
  await deleteButton(page).click();
  await expect(scanPageLabels(page)).toHaveText(["1"]);
  await expect(scanBand(page)).toHaveCount(0);
  await expect(anotherPageButton(page)).toBeEnabled();
});

test("scansione: salvata — la fascia verde con Apri in Documenti", async ({ page }) => {
  await openScanMode(page);
  await scanGlassPages(page, 1);
  await doneButton(page, "Fatto: 1 pagina in un PDF").click();
  const saved = main(page).locator('[data-band][data-tone="verde"]');
  await expect(saved).toContainText("Salvata in Documenti", { timeout: 20_000 });
  const name = (await backend(page, "savedPages"))[0].name;
  await expect(saved).toContainText(name);
  // Un fatto, non un allarme: non interrompe chi usa il lettore di schermo
  await expect(saved).toHaveRole("status");
  // In cima all'anteprima: sopra la barra, nella stessa colonna
  const [band, bar, column2] = [await saved.boundingBox(), await preview(page).getByRole("toolbar").boundingBox(), await preview(page).boundingBox()];
  expect(band!.y + band!.height).toBeLessThanOrEqual(bar!.y);
  expect(band!.x).toBeGreaterThanOrEqual(column2!.x);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.waitForTimeout(300);
    expect(await leggibilita(page, saved), colorScheme).toEqual([]);
  }
  // Con un ritaglio non salvato chiede prima di lasciarlo
  await ritagliaPagina(page);
  const open = saved.getByRole("button", { name: "Apri in Documenti" });
  await open.click();
  const question = page.getByRole("alertdialog", { name: "Chiudere senza salvare?" });
  await question.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(open).toBeFocused();
  await open.click();
  await question.getByRole("button", { name: "Chiudi senza salvare", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Documenti", exact: true })).toBeVisible();
  await expect(docCards(page).first()).toContainText(name);
});

test("scansione: elimina pagina — due di fila, e Annulla le rimette dall'ultima", async ({ page }) => {
  await openScanMode(page);
  await scanGlassPages(page, 3);
  await column(page).getByRole("button", { name: "Mostra la pagina 2" }).click();
  await preview(page).getByRole("button", { name: "Ruota a destra" }).click();
  const thumb = column(page).getByRole("button", { name: "Mostra la pagina 2" });
  const look = async () => {
    await thumb.click();
    await page.mouse.move(400, 700);
    return (await thumb.screenshot()).toString("base64");
  };
  await expect.poll(async () => (await look()) === (await page.waitForTimeout(300), await look())).toBe(true);
  const turned = await look();
  await deleteButton(page).click();
  await expect(undoNotice(page)).toContainText("Pagina 2 eliminata");
  await column(page).getByRole("button", { name: "Mostra la pagina 1" }).click();
  await deleteButton(page).click();
  await expect(undoNotice(page)).toContainText("2 pagine eliminate");
  await expect(scanPageLabels(page)).toHaveText(["1"]);
  // Anche l'ultima rimasta entra nella pila
  await deleteButton(page).click();
  await expect(undoNotice(page)).toContainText("3 pagine eliminate");
  await expect(scanPageLabels(page)).toHaveCount(0);

  await undoButton(page).click();
  await expect(undoNotice(page)).toContainText("2 pagine eliminate");
  await expect(scanPageLabels(page)).toHaveText(["1"]);
  await undoButton(page).click();
  await expect(undoNotice(page)).toContainText("Pagina 2 eliminata");
  await expect(scanPageLabels(page)).toHaveText(["1", "2"]);
  await undoButton(page).click();
  await expect(undoNotice(page)).toHaveCount(0);
  await expect(scanPageLabels(page)).toHaveText(["1", "2", "3"]);

  // La seconda è ancora girata, e ognuna è al suo posto: ogni pagina del finto backend è più larga di quella prima. Nel PDF esce girata: la sua larghezza è l'altezza
  await expect.poll(async () => (await look()) === turned, { timeout: 10_000 }).toBe(true);
  await doneButton(page, "Fatto: 3 pagine in un PDF").click();
  await expect.poll(async () => (await backend(page, "savedPages")).length, { timeout: 20_000 }).toBe(1);
  const [first, second, third] = (await backend(page, "savedPages"))[0].pages;
  expect(second.width).toBeGreaterThan(second.height);
  expect(second.height).toBeGreaterThan(first.width);
  expect(third.width).toBeGreaterThan(second.height);
});

test("scansione: elimina pagina — doppio clic e Invio tenuto premuto ne eliminano una sola", async ({ page }) => {
  await openScanMode(page);
  await scanGlassPages(page, 4);
  await column(page).getByRole("button", { name: "Mostra la pagina 1" }).click();
  await deleteButton(page).dblclick();
  await expect(undoNotice(page)).toContainText("Pagina 1 eliminata");
  await expect(scanPageLabels(page)).toHaveText(["1", "2", "3"]);

  await deleteButton(page).focus();
  for (let i = 0; i < 4; i++) await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(undoNotice(page)).toContainText("2 pagine eliminate");
  await expect(scanPageLabels(page)).toHaveText(["1", "2"]);
});

test("scansione: elimina pagina — se la scansione dopo non riesce, Annulla c'è ancora", async ({ page }) => {
  test.setTimeout(60_000);
  await openScanMode(page);
  await scanGlassPages(page, 1);
  await deleteButton(page).click();
  await page.evaluate(() => {
    window.__e2e.scanSaveError = { kind: "archive", message: "spazio esaurito sul disco" };
  });
  await holdJobs(page, true);
  await scanButton(page).click();
  await expect(scanPageLabels(page)).toHaveText(["1 · in corso"]);
  // Una scansione dura più dei 6 secondi dell'avviso: finché non si sa com'è andata, resta
  await page.waitForTimeout(7_000);
  await expect(undoNotice(page)).toBeVisible();
  await holdJobs(page, false);
  await expect(scanBand(page)).toContainText("spazio esaurito sul disco", { timeout: 10_000 });
  await undoButton(page).click();
  await expect(scanPageLabels(page)).toHaveText(["1"]);
  await expect(doneButton(page, "Fatto: 1 pagina in un PDF")).toBeEnabled();
});

test("scansione: elimina pagina — se Fatto non riesce, Annulla c'è ancora", async ({ page }) => {
  await openScanMode(page);
  await scanGlassPages(page, 2);
  await deleteButton(page).click();
  await page.evaluate(() => {
    window.__e2e.savePagesError = { kind: "archive", message: "spazio esaurito sul disco" };
  });
  await doneButton(page, "Fatto: 1 pagina in un PDF").click();
  await expect(scanBand(page)).toContainText("spazio esaurito sul disco", { timeout: 20_000 });
  await undoButton(page).click();
  await expect(scanPageLabels(page)).toHaveText(["1", "2"]);
  await page.evaluate(() => {
    window.__e2e.savePagesError = null;
  });
  await doneButton(page, "Fatto: 2 pagine in un PDF").click();
  await expect.poll(async () => (await backend(page, "savedPages")).length, { timeout: 20_000 }).toBe(1);
  expect((await backend(page, "savedPages"))[0].pages).toHaveLength(2);
});
