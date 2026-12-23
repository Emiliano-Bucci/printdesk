// Più pagine dal vetro nell'editor (lotto 4, T5): il pannello "Scansiona più
// pagine" al posto del pannello Stampa.
//
// Da T6 la schermata Scansione non c'è più: il riquadro Scansiona della
// Scrivania, "Scansiona un foglio" di Documenti vuoti e "Scansiona" della scheda
// "La stampante non stampa" aprono l'editor in modalità scansione (durante una
// stampa, l'editor con la stampa), e il parametro di prova
// `?modalita-scansione` di T5 non fa più niente. L'editor ha il titolo
// "Nuova scansione", la colonna Pagine vuota e il pannello. Ogni scansione è
// temporanea (start_scan con keep "temp", fuori dall'archivio), e le pagine
// lette con read_document entrano in fondo alla colonna. Durante una scansione
// la colonna ha la riga "N · in corso" e il pannello la riga "Pagina N" e
// "Ferma la scansione". "Fatto: N pagine in un PDF" si accende con almeno una
// pagina nella colonna e nessuna scansione in corso (T7).
//
// Gli spec di T5 cambiano solo in `openScanMode`: la modalità scansione
// arriva dal riquadro Scansiona della Scrivania.
//
// Da T7 "Fatto" salva le pagine della colonna, nell'ordine della colonna, in
// un PDF solo con save_pages ("Scansione …", in cima a Documenti), e l'editor
// passa al pannello Stampa con quel documento. Il finto backend dà a ogni
// pagina temporanea una larghezza un po' più grande della precedente
// (tempPageJpeg), così le misure che save_pages riceve dicono l'ordine.
import type { Page } from "@playwright/test";
import type { ArchiveEntry, CommandError } from "../src/api";
import type { SavedPages } from "../src/e2e/mockBackend";
import {
  backend,
  desk,
  docCards,
  editorTitle,
  expect,
  goTo,
  holdJobs,
  navItem,
  openApp,
  openPrint,
  printButton,
  printTile,
  scanTile,
  sections,
  statusLine,
  test,
  zone,
  zoneWord,
  type ScenarioName,
} from "./fixtures";
import { editorClose } from "./aiuti/editor";
import { firstSheetWaiting } from "./aiuti/stampa";

/** Il titolo del pannello, "Scansiona più pagine" */
const panelTitle = (page: Page) => page.getByRole("heading", { name: "Scansiona più pagine" });
/** Il pannello a destra dell'editor, con il titolo "Scansiona più pagine" */
const panel = (page: Page) => page.getByRole("complementary").filter({ has: panelTitle(page) });
/** La colonna delle pagine a sinistra */
const column = (page: Page) => page.getByRole("region", { name: "Pagine" });
/** Le righe sotto le miniature della colonna: "1", "2", "3 · in corso" */
const pageLabels = (page: Page) => column(page).getByText(/^\d+( · in corso)?$/);
/** La riga della pagina che si sta scansionando, "N · in corso" */
const inProgressRow = (page: Page) => column(page).getByText(/^\d+ · in corso$/);
/** La riga sotto il titolo dell'editor: la sorgente scelta, poi le pagine */
const detail = (page: Page, text: string | RegExp) =>
  page.getByRole("main").getByText(text, typeof text === "string" ? { exact: true } : undefined);

const group = (page: Page, name: "Da dove" | "Colore" | "Qualità") => panel(page).getByRole("group", { name });
const option = (page: Page, name: "Da dove" | "Colore" | "Qualità", label: string) =>
  group(page, name).getByRole("button", { name: label, exact: true });

const scanButton = (page: Page) => panel(page).getByRole("button", { name: "Scansiona", exact: true });
const anotherButton = (page: Page) => panel(page).getByRole("button", { name: "Un'altra pagina", exact: true });
/** "Fatto: 1 pagina in un PDF", "Fatto: 3 pagine in un PDF" */
const doneButton = (page: Page, pages: number) =>
  panel(page).getByRole("button", { name: pages === 1 ? "Fatto: 1 pagina in un PDF" : `Fatto: ${pages} pagine in un PDF`, exact: true });
const stopButton = (page: Page) => panel(page).getByRole("button", { name: "Ferma la scansione", exact: true });

/** Le richieste ricevute da start_scan, nell'ordine (keep "temp" per le scansioni temporanee) */
type ScanRequest = { settings: { source: string; resolution: number; color: string }; keep?: unknown };
const scanRequests = async (page: Page) => JSON.parse(JSON.stringify(await backend(page, "scans"))) as ScanRequest[];
/** Quante volte l'app ha chiamato un comando */
const callsOf = (page: Page, cmd: string) => page.evaluate((c) => window.__e2e.calls.filter((call) => call.cmd === c).length, cmd);

/** Il titolo h2 della schermata Scansione di prima (tolta da T6) */
const oldScanHeading = (page: Page) => page.getByRole("heading", { name: "Scansione", exact: true, level: 2 });

/** L'editor in modalità scansione: "Nuova scansione", la colonna vuota, il pannello e niente schermata Scansione */
async function expectScanMode(page: Page) {
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible({ timeout: 10_000 });
  await expect(panelTitle(page)).toBeVisible();
  await expect(oldScanHeading(page)).toHaveCount(0);
  await expect(pageLabels(page)).toHaveCount(0);
  await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
}

/**
 * L'app in modalità scansione: dalla Scrivania, con il riquadro Scansiona
 * (T6). Lo scanner è trovato quando "Scansiona" si accende.
 */
async function openScanMode(page: Page, scenario: ScenarioName = "pronta") {
  await openApp(page, { scenario });
  await scanTile(page).click();
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible({ timeout: 10_000 });
  await expect(panelTitle(page)).toBeVisible();
  await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
}

/** Una pagina dal vetro: Scansiona (o Un'altra pagina) e la pagina `n` arrivata nella colonna */
async function scanGlassPage(page: Page, n: number) {
  await (n === 1 ? scanButton(page) : anotherButton(page)).click();
  await expect(pageLabels(page)).toHaveText(Array.from({ length: n }, (_, i) => String(i + 1)), { timeout: 10_000 });
  await expect(anotherButton(page)).toBeEnabled({ timeout: 10_000 });
}

/** Due pagine dal vetro, poi la terza ferma a metà (i lavori fermi con holdJobs) */
async function thirdPageInProgress(page: Page) {
  await openScanMode(page);
  await scanGlassPage(page, 1);
  await scanGlassPage(page, 2);
  await holdJobs(page, true);
  await anotherButton(page).click();
  await expect(pageLabels(page)).toHaveText(["1", "2", "3 · in corso"]);
  // Lo scanner sta leggendo la terza pagina
  await expect
    .poll(async () => (await backend(page, "scanEvents")).filter((e) => e.event === "scanning").length, { timeout: 10_000 })
    .toBe(3);
}

test("scansione-nell-editor: dal riquadro Scansiona l'editor si apre in modalità scansione, colonna vuota e pannello Scansiona più pagine", async ({
  page,
}) => {
  await openScanMode(page);

  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  await expect(detail(page, "Dal vetro")).toBeVisible();
  // La colonna Pagine c'è, ed è vuota
  await expect(column(page)).toBeVisible();
  await expect(pageLabels(page)).toHaveCount(0);
  await expect(column(page).getByRole("button", { name: /^Mostra la pagina/ })).toHaveCount(0);

  // Il pannello, al posto del pannello Stampa: i tre gruppi con le loro scelte
  await expect(group(page, "Da dove").getByRole("button")).toHaveText(["Vetro", "Alimentatore"]);
  await expect(group(page, "Colore").getByRole("button")).toHaveText(["A colori", "Grigi"]);
  await expect(group(page, "Qualità").getByRole("button")).toHaveText(["Bozza", "Documento", "Foto"]);
  // Le scelte di partenza dell'artboard: vetro, a colori, Documento (300 dpi)
  await expect(option(page, "Da dove", "Vetro")).toHaveAttribute("aria-pressed", "true");
  await expect(option(page, "Colore", "A colori")).toHaveAttribute("aria-pressed", "true");
  await expect(option(page, "Qualità", "Documento")).toHaveAttribute("aria-pressed", "true");
  // Sotto il vetro disegnato, al centro (T17)
  await expect(page.getByRole("main").getByText("Metti il foglio sul vetro a faccia in giù, contro l'angolo con la freccia.", { exact: true })).toBeVisible();
  await expect(scanButton(page)).toBeEnabled();
  // Senza pagine né scansioni in corso: niente Un'altra pagina, Fatto, Ferma
  await expect(anotherButton(page)).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: /^Fatto:/ })).toHaveCount(0);
  await expect(stopButton(page)).toHaveCount(0);
  // Non è il pannello Stampa
  await expect(page.getByRole("main").getByRole("button", { name: /^Stampa( 1 pagina| \d+ pagine)?( × \d+)?$/ })).toHaveCount(0);
  expect(await callsOf(page, "start_scan")).toBe(0);
});

test("scansione-prima-pagina: Scansiona dal vetro fa una scansione temporanea, 1 · in corso, poi la pagina 1 nella colonna", async ({
  page,
}) => {
  await openScanMode(page);
  const archive = await backend(page, "archive");

  // La pagina resta a metà finché i lavori sono fermi
  await holdJobs(page, true);
  await scanButton(page).click();
  await expect(inProgressRow(page)).toHaveText("1 · in corso");
  await expect(pageLabels(page)).toHaveText(["1 · in corso"]);
  await expect(detail(page, "Dal vetro, la 1ª in corso")).toBeVisible();
  await expect(stopButton(page)).toBeVisible();
  // Finché arriva, nel pannello c'è solo il pulsante per fermarla (T17)
  await expect(doneButton(page, 1)).toHaveCount(0);

  // Arriva: la pagina 1 nella colonna, al posto della riga in corso
  await holdJobs(page, false);
  await expect(pageLabels(page)).toHaveText(["1"], { timeout: 10_000 });
  await expect(inProgressRow(page)).toHaveCount(0);
  await expect(column(page).getByRole("button", { name: "Mostra la pagina 1" })).toBeVisible();
  await expect(detail(page, "Dal vetro, 1 pagina")).toBeVisible();
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  await expect(anotherButton(page)).toBeEnabled();
  await expect(scanButton(page)).toHaveCount(0);
  await expect(stopButton(page)).toHaveCount(0);
  // Con una pagina pronta e niente in corso Fatto è acceso (T7)
  await expect(doneButton(page, 1)).toBeEnabled();

  // Una sola start_scan, temporanea, dal vetro; letta con read_document e fuori da Documenti
  const scans = await scanRequests(page);
  expect(scans).toHaveLength(1);
  expect(scans[0].keep).toBe("temp");
  expect(scans[0].settings.source).toBe("platen");
  expect(await callsOf(page, "read_document")).toBe(1);
  expect(await backend(page, "tempScans")).toEqual({});
  expect(await backend(page, "archive")).toEqual(archive);
});

test("scansione-un-altra-pagina: Un'altra pagina fa un'altra scansione temporanea e aggiunge la pagina in fondo", async ({ page }) => {
  await openScanMode(page);
  await scanGlassPage(page, 1);
  await expect(detail(page, "Dal vetro, 1 pagina")).toBeVisible();

  await anotherButton(page).click();
  await expect(pageLabels(page)).toHaveText(["1", "2"], { timeout: 10_000 });
  await expect(anotherButton(page)).toBeEnabled({ timeout: 10_000 });
  await expect(column(page).getByRole("button", { name: /^Mostra la pagina \d+$/ })).toHaveCount(2);
  await expect(column(page).getByRole("button", { name: "Mostra la pagina 1" })).toBeVisible();
  await expect(column(page).getByRole("button", { name: "Mostra la pagina 2" })).toBeVisible();
  await expect(detail(page, "Dal vetro, 2 pagine")).toBeVisible();
  await expect(doneButton(page, 2)).toBeEnabled();

  // Ancora una: la terza in fondo, le prime due restano
  await scanGlassPage(page, 3);
  await expect(detail(page, "Dal vetro, 3 pagine")).toBeVisible();

  const scans = await scanRequests(page);
  expect(scans).toHaveLength(3);
  expect(scans.map((s) => s.keep)).toEqual(["temp", "temp", "temp"]);
  expect(await callsOf(page, "read_document")).toBe(3);
});

test("scansione-terza-in-corso: con la terza pagina in corso, 1, 2 e 3 · in corso, Pagina 3, e Ferma la scansione", async ({ page }) => {
  await thirdPageInProgress(page);

  await expect(pageLabels(page)).toHaveText(["1", "2", "3 · in corso"]);
  await expect(detail(page, "Dal vetro, 2 pagine pronte, la 3ª in corso")).toBeVisible();
  // Al centro la pagina che arriva; nel pannello solo il pulsante per fermarla (T17)
  await expect(page.getByRole("main").getByText("Scansiono la pagina 3", { exact: true })).toBeVisible();
  await expect(anotherButton(page)).toHaveCount(0);
  await expect(doneButton(page, 3)).toHaveCount(0);
  await expect(stopButton(page)).toBeEnabled();
  // Le scelte restano visibili ma ferme
  await expect(option(page, "Da dove", "Alimentatore")).toBeDisabled();
  await expect(option(page, "Qualità", "Foto")).toBeDisabled();
  await holdJobs(page, false);
});

test("scansione-alimentatore-tre-pagine: dall'alimentatore con 3 fogli, 3 pagine nella colonna con una sola start_scan", async ({ page }) => {
  await openScanMode(page);
  await option(page, "Da dove", "Alimentatore").click();
  await expect(option(page, "Da dove", "Alimentatore")).toHaveAttribute("aria-pressed", "true");
  await expect(detail(page, /^Dall'alimentatore/)).toBeVisible();

  await scanButton(page).click();
  await expect(pageLabels(page)).toHaveText(["1", "2", "3"], { timeout: 10_000 });
  await expect(anotherButton(page)).toBeEnabled({ timeout: 10_000 });
  await expect(detail(page, /^Dall'alimentatore/)).toBeVisible();
  await expect(doneButton(page, 3)).toBeEnabled();

  const scans = await scanRequests(page);
  expect(scans).toHaveLength(1);
  expect(scans[0].keep).toBe("temp");
  expect(scans[0].settings.source).toBe("feeder");
  expect(await callsOf(page, "start_scan")).toBe(1);
});

test("scansione-alimentatore-vuoto: l'alimentatore vuoto lo dice, e Scansiona dice che non ci sono fogli, con la colonna vuota", async ({
  page,
}) => {
  await openScanMode(page, "alimentatore-vuoto");
  await option(page, "Da dove", "Alimentatore").click();
  await expect(page.getByRole("main").getByText("L'alimentatore è vuoto: metti i fogli a faccia in su.", { exact: true })).toBeVisible({
    timeout: 10_000,
  });

  await scanButton(page).click();
  await expect(panel(page).getByText("Non ci sono fogli nell'alimentatore. Mettili a faccia in su e riprova.", { exact: true })).toBeVisible({
    timeout: 10_000,
  });
  await expect(pageLabels(page)).toHaveCount(0);
  await expect(inProgressRow(page)).toHaveCount(0);
  await expect(column(page).getByRole("button", { name: /^Mostra la pagina/ })).toHaveCount(0);
  await expect(scanButton(page)).toBeEnabled();
  expect(await callsOf(page, "start_scan")).toBe(1);
  expect(await callsOf(page, "read_document")).toBe(0);
});

test("scansione-alimentatore-inceppato: fermo dopo 2 fogli, le 2 pagine nella colonna e la scansione incompleta nel pannello", async ({
  page,
}) => {
  await openScanMode(page, "alimentatore-inceppato");
  await option(page, "Da dove", "Alimentatore").click();
  await expect(option(page, "Da dove", "Alimentatore")).toHaveAttribute("aria-pressed", "true");

  await scanButton(page).click();
  await expect(pageLabels(page)).toHaveText(["1", "2"], { timeout: 10_000 });
  await expect(panel(page).getByText(/^Sono arrivate 2 pagine\. Il foglio 3 si è inceppato/)).toBeVisible({ timeout: 10_000 });
  await expect(inProgressRow(page)).toHaveCount(0);
  const scans = await scanRequests(page);
  expect(scans).toHaveLength(1);
  expect(scans[0].keep).toBe("temp");
});

test("scansione-ferma-a-meta: Ferma la scansione sulla terza pagina chiama cancel_scan e lascia le pagine 1 e 2", async ({ page }) => {
  await thirdPageInProgress(page);
  expect(await callsOf(page, "cancel_scan")).toBe(0);

  await stopButton(page).click();
  await expect.poll(() => callsOf(page, "cancel_scan")).toBeGreaterThanOrEqual(1);
  await expect(inProgressRow(page)).toHaveCount(0, { timeout: 10_000 });
  await expect(pageLabels(page)).toHaveText(["1", "2"]);
  await expect(column(page).getByRole("button", { name: /^Mostra la pagina \d+$/ })).toHaveCount(2);
  await expect(stopButton(page)).toHaveCount(0);
  await expect(anotherButton(page)).toBeEnabled();
  await expect(detail(page, "Dal vetro, 2 pagine")).toBeVisible();
  // Le pagine 1 e 2 sole: la terza non è mai stata letta
  expect(await callsOf(page, "read_document")).toBe(2);
  await holdJobs(page, false);
});

// ——— T6: via la schermata Scansione, Scansiona apre l'editor da ogni parte ———

test("scansione-dal-riquadro: il riquadro Scansiona della Scrivania apre l'editor in modalità scansione, a finestra intera", async ({
  page,
}) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  await expect(navItem(page, "Scrivania")).toHaveAttribute("aria-current", "page");

  await scanTile(page).click();
  await expectScanMode(page);
  await expect(detail(page, "Dal vetro")).toBeVisible();
  // L'editor è a finestra intera (T6): la barra laterale non c'è
  await expect(sections(page)).toBeHidden();
  // Non è il pannello Stampa, e nessuna scansione parte da sola
  await expect(printButton(page)).toHaveCount(0);
  expect(await callsOf(page, "start_scan")).toBe(0);
});

test("scansione-da-documenti-vuoti: in Documenti vuoti, Scansiona un foglio apre l'editor in modalità scansione", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  await goTo(page, "Documenti");
  const main = page.getByRole("main");
  // Lo stato vuoto della tavola cp/documenti-vuoti (T19)
  await expect(main.getByText("Qui finisce tutto quello che fai con PrintDesk")).toBeVisible();

  await main.getByRole("button", { name: "Scansiona un foglio" }).click();
  await expectScanMode(page);
  // L'editor è a finestra intera (T6): la barra laterale non c'è
  await expect(sections(page)).toBeHidden();
  expect(await callsOf(page, "start_scan")).toBe(0);
});

test("scansione-dalla-pagina-stampante: con la stampa bloccata, Scansiona nella scheda La stampante non stampa apre l'editor in modalità scansione", async ({
  page,
}) => {
  await openApp(page, { scenario: "stampa-bloccata", savedStatus: "pronta" });
  await expect(zoneWord(page)).toHaveText("Non stampa");
  await goTo(page, "Stampante");
  const card = page.getByRole("main").getByRole("alert", { name: "La stampante non stampa" });
  await expect(card).toBeVisible();

  await card.getByRole("button", { name: "Scansiona", exact: true }).click();
  await expectScanMode(page);
  // L'editor è a finestra intera (T6): la barra laterale non c'è
  await expect(sections(page)).toBeHidden();
});

test("scansione-durante-una-stampa: con una stampa in corso il riquadro Scansiona apre l'editor con la stampa, senza la modalità scansione", async ({
  page,
}) => {
  await openPrint(page);
  await holdJobs(page, true);
  await printButton(page).click();
  // La prima pagina è nella stampante e nessun foglio è ancora uscito
  const progress = firstSheetWaiting(page);
  await expect(progress).toBeVisible({ timeout: 10_000 });

  // Sulla Scrivania, mentre la stampa va avanti
  await goTo(page, "Scrivania");
  await scanTile(page).click();

  // L'editor con la stampa in corso: lo stesso documento, lo stesso avanzamento
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible({ timeout: 10_000 });
  await expect(progress).toBeVisible();
  await expect(sections(page)).toBeHidden();
  // Niente modalità scansione, niente schermata Scansione
  await expect(editorTitle(page, "Nuova scansione")).toHaveCount(0);
  await expect(panelTitle(page)).toHaveCount(0);
  await expect(oldScanHeading(page)).toHaveCount(0);
  expect(await callsOf(page, "start_scan")).toBe(0);

  await holdJobs(page, false);
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
  expect(await callsOf(page, "start_scan")).toBe(0);
});

test("scansione-parametro-di-prova-tolto: con ?modalita-scansione l'app si apre sulla Scrivania, come senza il parametro", async ({ page }) => {
  // L'app già aperta una volta, poi con il parametro di prova di T5
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  await page.goto("/?modalita-scansione");

  await expect(desk(page)).toBeVisible({ timeout: 10_000 });
  await expect(zoneWord(page)).toHaveText("Pronta");
  await expect(navItem(page, "Scrivania")).toHaveAttribute("aria-current", "page");
  await expect(scanTile(page)).toBeVisible();
  await expect(printTile(page)).toBeVisible();
  // Niente editor in modalità scansione
  await expect(editorTitle(page, "Nuova scansione")).toHaveCount(0);
  await expect(panelTitle(page)).toHaveCount(0);
  await expect(column(page)).toHaveCount(0);
  // Dopo un attimo è ancora la Scrivania: lo scanner non si cerca e non parte niente
  await page.waitForTimeout(500);
  await expect(navItem(page, "Scrivania")).toHaveAttribute("aria-current", "page");
  await expect(panelTitle(page)).toHaveCount(0);
  expect(await callsOf(page, "start_scan")).toBe(0);
});

// ——— T7: "Fatto" salva un solo PDF in Documenti ———

/** Il nome che "Fatto" dà al PDF: scanName(new Date()), "Scansione 2026-12-15 10.12" */
const SCAN_NAME = /^Scansione \d{4}-\d{2}-\d{2} \d{2}\.\d{2}$/;
/** L'errore di save_pages in AC2: il motivo che il pannello deve mostrare */
const DISK_FULL: CommandError = { kind: "archive", message: "non c'è più spazio sul disco" };
/** Il motivo di "Un'altra pagina" spento con la colonna piena (MAX_SAVED_PAGES) */
const MAX_PAGES_REASON = "Si salvano al massimo 40 pagine alla volta.";

const savedPages = (page: Page) => backend(page, "savedPages") as Promise<SavedPages[]>;
const archiveOf = (page: Page) => backend(page, "archive") as Promise<ArchiveEntry[]>;
/** Cosa dice il pannello: la fascia con un errore, o la riga sopra i pulsanti */
const tipBox = statusLine;

/** Sposta la pagina `n` di `steps` posti in su con la tastiera, dalla sua maniglia */
async function movePageUp(page: Page, n: number, steps: number) {
  const handle = column(page).getByRole("button", { name: `Sposta la pagina ${n}` });
  await handle.focus();
  for (let i = 0; i < steps; i++) await page.keyboard.press("ArrowUp");
  // Il nome segue il posto: la maniglia a fuoco è quella della pagina spostata
  await expect(column(page).getByRole("button", { name: `Sposta la pagina ${n - steps}` })).toBeFocused();
}

/** Tre pagine dal vetro nella colonna, la terza spostata in cima; i numeri restano quelli dei posti */
async function threePagesThirdFirst(page: Page) {
  await openScanMode(page);
  await scanGlassPage(page, 1);
  await scanGlassPage(page, 2);
  await scanGlassPage(page, 3);
  await movePageUp(page, 3, 2);
  await expect(pageLabels(page)).toHaveText(["1", "2", "3"]);
}

// T7/AC1
test("scansione-fatto-un-pdf: Fatto salva le 3 pagine nell'ordine della colonna in un PDF solo, in cima a Documenti, e l'editor passa alla stampa", async ({
  page,
}) => {
  await threePagesThirdFirst(page);
  const before = await archiveOf(page);
  expect(await callsOf(page, "save_pages")).toBe(0);

  await expect(doneButton(page, 3)).toBeEnabled();
  await doneButton(page, 3).click();

  // Una sola save_pages, con il nome "Scansione …" a 300 dpi e le 3 pagine
  await expect.poll(async () => (await savedPages(page)).length, { timeout: 20_000 }).toBe(1);
  const saved = (await savedPages(page))[0];
  expect(saved.name, "il nome del PDF").toMatch(/^Scansione /);
  expect(saved.name).toMatch(SCAN_NAME);
  expect(saved.dpi, "la risoluzione delle pagine mandate (CROP_DPI)").toBe(300);
  expect(saved.pages, "tutte le pagine della colonna").toHaveLength(3);
  // Ogni pagina temporanea è un po' più larga della precedente: la 3 è la più
  // larga, la 1 la più stretta. Nell'ordine della colonna (3, 1, 2) le
  // larghezze sono quindi grande, piccola, media.
  const [first, second, third] = saved.pages.map((p) => p.width);
  expect(first, `larghezze ricevute ${saved.pages.map((p) => p.width).join(", ")}: la pagina 3 prima`).toBeGreaterThan(third);
  expect(third, `larghezze ricevute ${saved.pages.map((p) => p.width).join(", ")}: la pagina 1 al secondo posto`).toBeGreaterThan(second);

  // Il PDF nuovo in cima a Documenti, gli altri com'erano
  const after = await archiveOf(page);
  expect(after).toHaveLength(before.length + 1);
  expect(after[0].name).toBe(saved.name);
  expect(after[0].format).toBe("pdf");
  expect(after[0].pages).toBe(3);
  expect(after.slice(1)).toEqual(before);

  // L'editor lascia la modalità scansione: il pannello Stampa, con il nome del documento salvato
  await expect(editorTitle(page, saved.name)).toBeVisible({ timeout: 10_000 });
  await expect(panelTitle(page)).toHaveCount(0);
  await expect(editorTitle(page, "Nuova scansione")).toHaveCount(0);
  await expect(printButton(page)).toHaveText("Stampa 3 pagine", { timeout: 10_000 });

  // Una volta sola, anche dopo un attimo
  await page.waitForTimeout(1_000);
  expect(await callsOf(page, "save_pages"), "save_pages chiamato più di una volta").toBe(1);

  await goTo(page, "Documenti");
  await expect(docCards(page)).toHaveCount(before.length + 1);
  await expect(docCards(page).first()).toContainText(saved.name);
});

// T7/AC2
test("scansione-fatto-errore: se save_pages fallisce il pannello dice il motivo e l'editor resta in modalità scansione con le pagine", async ({
  page,
}) => {
  await openScanMode(page);
  await scanGlassPage(page, 1);
  await scanGlassPage(page, 2);
  const before = await archiveOf(page);
  await page.evaluate((error) => {
    window.__e2e.savePagesError = error;
  }, DISK_FULL);

  await expect(doneButton(page, 2)).toBeEnabled();
  await doneButton(page, 2).click();

  // Il motivo nel riquadro del pannello
  await expect(tipBox(page)).toContainText(DISK_FULL.message, { timeout: 20_000 });
  expect(await callsOf(page, "save_pages"), "save_pages chiamato").toBeGreaterThanOrEqual(1);
  expect(await archiveOf(page), "l'archivio non cambia").toEqual(before);

  // Ancora in modalità scansione, con le due pagine nella colonna
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  await expect(panelTitle(page)).toBeVisible();
  await expect(pageLabels(page)).toHaveText(["1", "2"]);
  await expect(column(page).getByRole("button", { name: /^Mostra la pagina \d+$/ })).toHaveCount(2);
  await expect(printButton(page)).toHaveCount(0);
  await expect(doneButton(page, 2)).toBeVisible();
  await expect(anotherButton(page)).toBeVisible();
});

// T7/AC3
test("scansione-fatto-doppio-clic: due clic di fila su Fatto chiamano save_pages una volta sola", async ({ page }) => {
  await openScanMode(page);
  await scanGlassPage(page, 1);
  await scanGlassPage(page, 2);
  const before = await archiveOf(page);

  await expect(doneButton(page, 2)).toBeEnabled();
  // Due clic nello stesso momento, prima che React ridisegni il pulsante
  await doneButton(page, 2).evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });

  await expect.poll(async () => (await savedPages(page)).length, { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
  const saved = (await savedPages(page))[0];
  await expect(editorTitle(page, saved.name)).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(1_000);
  expect(await callsOf(page, "save_pages"), "save_pages chiamato più di una volta").toBe(1);
  expect(await savedPages(page)).toHaveLength(1);
  expect(await archiveOf(page)).toHaveLength(before.length + 1);
});

// T7/AC4
test("scansione-al-massimo-40-pagine: con 40 pagine nella colonna Un'altra pagina è spento con il motivo, Fatto resta acceso", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openScanMode(page, "alimentatore-40-fogli");
  await option(page, "Da dove", "Alimentatore").click();
  await expect(option(page, "Da dove", "Alimentatore")).toHaveAttribute("aria-pressed", "true");

  await scanButton(page).click();
  await expect(pageLabels(page)).toHaveCount(40, { timeout: 60_000 });
  await expect(inProgressRow(page)).toHaveCount(0, { timeout: 30_000 });
  await expect(stopButton(page)).toHaveCount(0, { timeout: 30_000 });
  expect(await callsOf(page, "start_scan")).toBe(1);

  // Un'altra pagina spento, con il motivo nel pannello
  await expect(anotherButton(page)).toBeDisabled();
  await expect(panel(page).getByText(MAX_PAGES_REASON, { exact: true })).toBeVisible();
  // Fatto acceso: le 40 pagine si salvano
  await expect(doneButton(page, 40)).toBeEnabled();
  expect(await callsOf(page, "save_pages")).toBe(0);
});

// ——— Chiudi con pagine non salvate ———

const closeQuestion = (page: Page) => page.getByRole("alertdialog", { name: "Chiudere senza salvare?" });

test("scansione-chiudi: con pagine non salvate Chiudi chiede, Annulla ed Esc le tengono, la conferma le lascia", async ({ page }) => {
  await openScanMode(page);
  await scanButton(page).click();
  await expect(pageLabels(page)).toHaveText(["1"], { timeout: 10_000 });
  await expect(anotherButton(page)).toBeEnabled({ timeout: 10_000 });

  await editorClose(page).click();
  await expect(closeQuestion(page)).toBeFocused();
  await expect(closeQuestion(page)).toHaveAccessibleDescription("La pagina scansionata non è in Documenti: chiudendo si perde.");
  await closeQuestion(page).getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(closeQuestion(page)).toHaveCount(0);
  await expect(editorClose(page)).toBeFocused();

  await anotherButton(page).click();
  await expect(pageLabels(page)).toHaveText(["1", "2"], { timeout: 10_000 });
  await expect(anotherButton(page)).toBeEnabled({ timeout: 10_000 });
  await editorClose(page).click();
  await expect(closeQuestion(page)).toHaveAccessibleDescription("Le 2 pagine scansionate non sono in Documenti: chiudendo si perdono.");
  await page.keyboard.press("Escape");
  await expect(closeQuestion(page)).toHaveCount(0);
  await expect(pageLabels(page)).toHaveText(["1", "2"]);

  await editorClose(page).click();
  await closeQuestion(page).getByRole("button", { name: "Chiudi senza salvare", exact: true }).click();
  await expect(desk(page)).toBeVisible();
  expect(await callsOf(page, "save_pages"), "chiudere non salva").toBe(0);
});

test("scansione-chiudi: senza pagine Chiudi non chiede niente", async ({ page }) => {
  await openScanMode(page);
  await editorClose(page).click();
  await expect(desk(page)).toBeVisible();
  await expect(closeQuestion(page)).toHaveCount(0);
});

// T7/AC5 del lotto di allora. Da T6 (contro-proposta) la barra stretta non
// c'è più: lo stato durante la scansione lo dice la pillola, con le parole
// del catalogo («In scansione · pagina N»)
test("scansione-stato-nella-pillola: durante una scansione nell'editor la pillola dice In scansione", async ({ page }) => {
  await openScanMode(page);
  await expect(zoneWord(page)).toHaveText("Pronta");

  await holdJobs(page, true);
  await scanButton(page).click();
  await expect(inProgressRow(page)).toHaveText("1 · in corso");
  await expect(zoneWord(page)).toHaveText("In scansione");
  await expect(zone(page).getByText("Scansione in corso")).toHaveCount(0);

  // Arrivata la pagina, la pillola torna come prima
  await holdJobs(page, false);
  await expect(pageLabels(page)).toHaveText(["1"], { timeout: 10_000 });
  await expect(zoneWord(page)).toHaveText("Pronta", { timeout: 10_000 });

  // Anche con Un'altra pagina
  await expect(anotherButton(page)).toBeEnabled({ timeout: 10_000 });
  await holdJobs(page, true);
  await anotherButton(page).click();
  await expect(pageLabels(page)).toHaveText(["1", "2 · in corso"]);
  await expect(zoneWord(page)).toHaveText("In scansione");
  await holdJobs(page, false);
  await expect(pageLabels(page)).toHaveText(["1", "2"], { timeout: 10_000 });
});
