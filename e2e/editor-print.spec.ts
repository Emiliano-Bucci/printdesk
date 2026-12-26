// L'editor di stampa (lotto 2): la colonna delle pagine (escludere, riordinare),
// l'intervallo scritto, il fronte e retro in due giri, il senza bordi, e la
// stampa in corso che resta nell'editor con le pagine segnate.
import type { Page } from "@playwright/test";
import { ARCHIVE } from "../src/e2e/scenarios";
import {
  A4_300DPI,
  chooseFiles,
  choosePages,
  desk,
  docCard,
  docPanel,
  editorTitle,
  expect,
  expectBackendHealthy,
  expectNoLayoutShift,
  goTo,
  holdJobs,
  makePdf,
  makePng,
  openApp,
  openMoreOptions,
  openPrint,
  pill,
  openSection,
  optionSwitch,
  printButton,
  printTile,
  resumeRun,
  sentPages,
  setScenario,
  sheetsBox,
  test,
  titleBar,
  zoneWord,
} from "./fixtures";
import { expectStep, firstSheetWaiting, turnTitle } from "./aiuti/stampa";


const pdf = (pages: number) => ({ name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(pages) });
/** La colonna delle pagine e le sue righe ("2", "3 · esclusa", "1 · stampata") */
const strip = (page: Page) => page.getByRole("main").getByRole("region", { name: "Pagine" });
const stripRows = (page: Page) => strip(page).getByRole("listitem");
/** Il numero sotto ogni miniatura, nell'ordine della colonna */
const expectRows = (page: Page, rows: string[]) => expect(stripRows(page)).toHaveText(rows);
/** I nomi dei lavori senza il riferimento della stampa e il nome del file */
const sentNames = async (page: Page) => (await sentPages(page)).map((p) => p.jobName.replace(/^relazione\.pdf · | · #[0-9a-f]{4}$/g, ""));
const finished = (page: Page) => expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
const firstPageWaiting = (page: Page) => firstSheetWaiting(page);
/** L'anteprima: la pagina sul foglio */
const sheetImage = (page: Page) => page.getByRole("main").getByRole("img", { name: /^La pagina \d+ sul foglio/ });

test.describe("la colonna delle pagine", () => {
  test("scenario pronta: PDF di 3 pagine, la 3 esclusa e l'ordine 2-1: print_page due volte, in quell'ordine", async ({ page }) => {
    await openPrint(page, { file: pdf(3) });
    await expect(page.getByRole("main").getByText("3 pagine, A4, dal Mac")).toBeVisible();
    await expectRows(page, ["1", "2", "3"]);
    await expect(printButton(page)).toHaveText("Stampa 3 pagine");

    await strip(page).getByRole("checkbox", { name: "Stampa la pagina 3" }).uncheck();
    // Spostata con la tastiera: la maniglia resta a fuoco nel posto nuovo, e lo dice
    const handle = strip(page).getByRole("button", { name: "Sposta la pagina 2" });
    await handle.focus();
    await page.keyboard.press("ArrowUp");
    await expect(handle).toBeFocused();
    await expect(strip(page).getByText("Pagina 2 spostata al posto 1 di 3, prima della pagina 1.")).toBeAttached();
    await expectRows(page, ["2", "1", "3 · esclusa"]);

    await expect(sheetsBox(page)).toHaveText("2 pagine, solo fronte, a colori: 2 fogli A4.");
    await expect(printButton(page)).toHaveText("Stampa 2 pagine");
    await expect(page.getByText("Foglio 1 di 2, la pagina 3 è esclusa", { exact: true })).toBeVisible();
    await expectNoLayoutShift(page);

    await printButton(page).click();
    await finished(page);
    expect(await sentNames(page)).toEqual(["pagina 2 di 3", "pagina 1 di 3"]);
    // Durante e dopo la stampa la colonna mostra le pagine stampate, nell'ordine scelto
    await expectRows(page, ["2 · stampata", "1 · stampata"]);
    await expectBackendHealthy(page);
  });

  test("scenario pronta: una pagina trascinata sopra un'altra prende il suo posto", async ({ page }) => {
    await openPrint(page, { file: pdf(3) });
    const rows = stripRows(page);
    await rows.nth(2).dragTo(rows.nth(0));
    await expectRows(page, ["3", "1", "2"]);
    await printButton(page).click();
    await finished(page);
    expect(await sentNames(page)).toEqual(["pagina 3 di 3", "pagina 1 di 3", "pagina 2 di 3"]);
  });

  test("scenario pronta: \"1-3, 5\" su 5 pagine esclude la 4 anche nella colonna", async ({ page }) => {
    await openPrint(page, { file: pdf(5) });
    await choosePages(page, "1-3, 5");
    await expectRows(page, ["1", "2", "3", "4 · esclusa", "5"]);
    await expect(sheetsBox(page)).toHaveText("4 pagine, solo fronte, a colori: 4 fogli A4.");
    await page.getByRole("button", { name: /^Colore, carta, margini/ }).click();
    // La riga sparisce: il focus va al primo campo che si può usare
    await expect(page.getByRole("group", { name: "Colore", exact: true }).getByRole("button", { name: "A colori" })).toBeFocused();
    await printButton(page).click();
    await finished(page);
    expect(await sentNames(page)).toEqual(["pagina 1 di 5", "pagina 2 di 5", "pagina 3 di 5", "pagina 5 di 5"]);
  });

  test("scenario pronta: l'ultima pagina rimasta non si toglie, e la casella dice perché", async ({ page }) => {
    await openPrint(page, { file: pdf(2) });
    await strip(page).getByRole("checkbox", { name: "Stampa la pagina 1" }).uncheck();
    const last = strip(page).getByRole("checkbox", { name: "Stampa la pagina 2" });
    await expect(last).toBeDisabled();
    await expect(last).toBeChecked();
    await expect(last).toHaveAccessibleDescription("Almeno una pagina va stampata");
    await strip(page).getByRole("checkbox", { name: "Stampa la pagina 1" }).check();
    await expect(last).toBeEnabled();
  });

  test("scenario pronta: un file aggiunto si mette in fondo alla colonna", async ({ page }) => {
    await openPrint(page, { file: pdf(2) });
    await page
      .locator('input[type="file"][aria-label="Aggiungi un file"]')
      .setInputFiles({ name: "allegato.pdf", mimeType: "application/pdf", buffer: makePdf(1) });
    await expect(editorTitle(page, "relazione.pdf e un altro")).toBeVisible();
    await expectRows(page, ["1", "2", "3"]);
    await expect(printButton(page)).toHaveText("Stampa 3 pagine");
  });
});

test.describe("anteprima", () => {
  test("scenario pronta: la pagina sul foglio, girata e ingrandita; Ritaglia è acceso", async ({ page }) => {
    await openPrint(page, { file: pdf(3) });
    await expect(sheetImage(page)).toHaveAccessibleName("La pagina 1 sul foglio A4");
    const tools = page.getByRole("toolbar", { name: "Pagina sul foglio" });
    await expect(tools.getByRole("button", { name: "Ritaglia" })).toBeEnabled();
    await expect(tools.getByRole("group", { name: "Come sta la pagina sul foglio" }).getByRole("button", { name: "Adatta", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await tools.getByRole("button", { name: "Reale" }).click();
    await tools.getByRole("button", { name: "Ruota a destra" }).click();

    await strip(page).getByRole("button", { name: "Mostra la pagina 2" }).click();
    await expect(page.getByText("Foglio 2 di 3", { exact: true })).toBeVisible();
    await expect(sheetImage(page)).toHaveAccessibleName("La pagina 2 sul foglio A4");
    const zoom = page.getByRole("button", { name: /^Zoom \d+%/ });
    const before = await zoom.textContent();
    await page.getByRole("button", { name: "Ingrandisci" }).click();
    await expect(zoom).not.toHaveText(before!);

    await printButton(page).click();
    await finished(page);
    const sent = await sentPages(page);
    // Reale e ruotata solo la pagina 1: tutte restano A4 a 300 dpi
    expect(sent.map((p) => [p.width, p.height])).toEqual([
      [A4_300DPI.width, A4_300DPI.height],
      [A4_300DPI.width, A4_300DPI.height],
      [A4_300DPI.width, A4_300DPI.height],
    ]);
  });
});

test.describe("fronte e retro", () => {
  // La stampante pronta, come la OfficeJet, non gira il foglio da sola: il fronte e retro si fa in due giri
  test("scenario pronta: fronte e retro, primo giro, i fogli da girare al posto dell'anteprima, secondo giro", async ({ page }) => {
    await openPrint(page, { file: pdf(4) });
    await openMoreOptions(page);
    await optionSwitch(page, "Fronte e retro").click();
    await expect(sheetsBox(page)).toHaveText("4 pagine, fronte e retro, a colori: 2 fogli A4.");
    await expect(printButton(page)).toHaveText("Stampa i fronti (1° giro)");
    await printButton(page).click();

    await expect(turnTitle(page)).toBeVisible({ timeout: 15_000 });
    await expect(zoneWord(page)).toHaveText("Gira i fogli");
    await expect(sheetImage(page)).toHaveCount(0);
    // Tornando all'editor il focus va sui fogli da girare, prima del pannello
    await goTo(page, "Scrivania");
    await goTo(page, "Stampa");
    await expect(turnTitle(page)).toBeFocused();
    // Il nome del documento resta in alto, e la colonna dice cosa è già uscito,
    // nell'ordine del documento: non si rimescola per i giri del fronte/retro
    await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
    await expectRows(page, ["1 · stampata", "2 · da stampare", "3 · stampata", "4 · da stampare"]);
    expect(await sentNames(page)).toEqual(["pagina 1 di 4", "pagina 3 di 4"]);

    await page.getByRole("button", { name: "Ho rimesso i fogli, stampa i retro" }).click();
    await finished(page);
    expect(await sentNames(page)).toEqual(["pagina 1 di 4", "pagina 3 di 4", "pagina 2 di 4", "pagina 4 di 4"]);
    await expectRows(page, ["1 · stampata", "2 · stampata", "3 · stampata", "4 · stampata"]);
    await expectBackendHealthy(page);
  });
});

test("barra del titolo: un documento aperto da Documenti dice il suo formato e da dove viene", async ({ page }) => {
  // La tavola cp/editor-salva: «3 pagine, PDF, da Documenti»
  await openSection(page, "Documenti", { scenario: "archivio" });
  const bolletta = ARCHIVE.find((e) => e.name === "Bolletta luce")!;
  await docCard(page, bolletta.name).click();
  await docPanel(page).getByRole("button", { name: "Apri", exact: true }).click();
  await expect(editorTitle(page, bolletta.name)).toBeVisible();
  const detail = titleBar(page).getByText(`${bolletta.pages} pagine, PDF, da Documenti`, { exact: true });
  await expect(detail).toBeVisible({ timeout: 10_000 });

  // Con un file del Mac aggiunto non è più quel documento
  const chooser = page.waitForEvent("filechooser");
  await strip(page).getByRole("button", { name: /^Aggiungi/ }).click();
  await (await chooser).setFiles({ name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(1) });
  await expect(titleBar(page).getByText(`${bolletta.pages + 1} pagine, A4, dal Mac`, { exact: true })).toBeVisible({ timeout: 10_000 });
});

test.describe("senza bordi", () => {
  // T13: il senza bordi è una scelta della riga Margini; sulla busta la riga
  // resta con il solo «Normali» e lo spiega sotto (catalogo editor.md,
  // «Senza bordi spento sulla busta»)
  test("scenario senza-bordi-busta: scelto sul 10 × 15, sulla busta Margini offre solo Normali e lo spiega", async ({ page }) => {
    await openPrint(page, { scenario: "senza-bordi-busta", file: { name: "mare.png", mimeType: "image/png", buffer: makePng(1500, 1000) } });
    await openMoreOptions(page);
    await page.getByRole("combobox", { name: "Formato" }).selectOption("om_small-photo_100x150mm");
    const margins = page.getByRole("group", { name: "Margini", exact: true });
    const none = margins.getByRole("button", { name: "Senza bordi", exact: true });
    await expect(none).toBeEnabled();
    await none.click();
    await expect(none).toHaveAttribute("aria-pressed", "true");
    await expect(sheetsBox(page)).toHaveText("1 pagina, solo fronte, a colori: 1 foglio Foto 10 × 15 cm senza bordi.");
    // Senza bordi la pagina riempie il foglio: Adatta non si sceglie, e l'anteprima mostra Riempi
    await expect(page.getByRole("button", { name: "Adatta", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Riempi" })).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("combobox", { name: "Formato" }).selectOption("iso_dl_110x220mm");
    await expect(none).toHaveCount(0);
    await expect(margins.getByRole("button", { name: "Normali", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(margins).toHaveAccessibleDescription("Con le buste non si stampa senza bordi.");
    await expect(sheetsBox(page)).toHaveText("1 pagina, solo fronte, a colori: 1 foglio Busta DL.");
    // Sulla busta il senza bordi non parte: la pagina torna adattata, con i bordi
    await expect(page.getByRole("button", { name: "Adatta", exact: true })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Adatta", exact: true })).toHaveAttribute("aria-pressed", "true");

    await printButton(page).click();
    await finished(page);
    const [sent] = await sentPages(page);
    expect(sent.options).toMatchObject({ borderless: false, widthHmm: 11000, heightHmm: 22000 });
  });
});

test.describe("la stampa in corso resta nell'editor", () => {
  test("scenario carta-finita-in-stampa: l'avviso nell'editor, Fatto controlla riprende, le pagine si segnano", async ({ page }) => {
    await openPrint(page);
    await holdJobs(page, true);
    await printButton(page).click();
    await expect(firstPageWaiting(page)).toBeVisible({ timeout: 10_000 });
    await expectRows(page, ["1 · in stampa", "2 · da stampare", "3 · da stampare"]);

    await setScenario(page, "carta-finita-in-stampa");
    const panel = page.getByRole("complementary", { name: "Pannello" });
    await expect(panel.getByRole("heading", { name: "Stampa in pausa" })).toBeVisible({ timeout: 3_000 });
    await expectStep(page, "Fogli usciti", "fermo", "In pausa: 0 di 3");
    await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
    await expectRows(page, ["1 · in attesa", "2 · da stampare", "3 · da stampare"]);

    await setScenario(page, "pronta");
    await holdJobs(page, false);
    await panel.getByRole("button", { name: "Ho messo la carta" }).click();
    await finished(page);
    await expectRows(page, ["1 · stampata", "2 · stampata", "3 · stampata"]);
    expect(await sentPages(page)).toHaveLength(3);
  });

  test("scenario stampa-bloccata: Stampa spento nell'editor, col motivo", async ({ page }) => {
    await openPrint(page, { scenario: "stampa-bloccata", savedStatus: "pronta" });
    await expect(printButton(page)).toBeDisabled();
    await expect(sheetsBox(page)).not.toHaveText("");
    await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
    expect(await sentPages(page)).toHaveLength(0);
  });

  test("scenario stampa-rifiutata: l'errore nell'editor, e si torna al pannello Stampa", async ({ page }) => {
    await openPrint(page, { scenario: "stampa-rifiutata" });
    await printButton(page).click();
    const panel = page.getByRole("complementary", { name: "Pannello" });
    await expect(panel.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 10_000 });
    await expect(panel.getByRole("alert", { name: "La stampante ha rifiutato il foglio 1" })).toContainText("non accetta queste opzioni");
    await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
    await panel.getByRole("button", { name: "Torna alle opzioni" }).click();
    await expect(page.getByRole("tab", { name: "Stampa", selected: true })).toBeVisible();
    await expect(printButton(page)).toBeEnabled();
  });

  test("scenario pronta: Chiudi durante una stampa non la ferma, e la Scrivania la mostra", async ({ page }) => {
    await openPrint(page);
    await holdJobs(page, true);
    await printButton(page).click();
    await expect(firstPageWaiting(page)).toBeVisible({ timeout: 10_000 });
    // Fra la pillola e la versione, senza finire sotto nessuna delle due, anche con la finestra più stretta
    const note = page.getByText("La stampa continua anche se torni alla Scrivania");
    await expect(note).toBeVisible();
    for (const width of [1120, 960]) {
      await page.setViewportSize({ width, height: 720 });
      const [before, words, after] = await Promise.all([pill(page).locator("[data-part=face]"), note, page.locator("[data-version]")].map((l) => l.boundingBox()));
      expect(words!.x, `dopo la pillola a ${width} px`).toBeGreaterThanOrEqual(before!.x + before!.width);
      expect(words!.x + words!.width, `prima della versione a ${width} px`).toBeLessThanOrEqual(after!.x);
    }
    await page.setViewportSize({ width: 1120, height: 720 });

    await page.getByRole("main").getByRole("button", { name: "Chiudi", exact: true }).click();
    await expect(desk(page)).toBeVisible();
    // La pillola nomina il file che stampa (T6: lo stato è nella pillola)
    await expect(zoneWord(page)).toHaveText("Stampa relazione.pdf");
    expect(await page.evaluate(() => window.__e2e.canceled)).toEqual([]);

    // Il riquadro riporta all'editor con la stampa, che finisce
    await goTo(page, "Stampa");
    await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
    await holdJobs(page, false);
    await finished(page);
    expect(await sentPages(page)).toHaveLength(3);
  });

  test("scenario pronta: stampa fallita, Chiudi tiene la ripresa e la Scrivania la offre", async ({ page }) => {
    await openPrint(page);
    // Rifiutata due volte: anche il primo tentativo di riprendere si ferma
    await page.evaluate(() => {
      const error = { kind: "rejected" as const, message: "documento non valido" };
      window.__e2e.faults.push({ send: 2, error }, { send: 3, error });
    });
    await printButton(page).click();
    const panel = page.getByRole("complementary", { name: "Pannello" });
    await expect(panel.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 15_000 });

    await page.getByRole("main").getByRole("button", { name: "Chiudi", exact: true }).click();
    // La fascia della Scrivania: riprende da sola, senza un altro clic nell'editor
    const band = page.getByRole("alert", { name: "relazione.pdf non è finita", exact: true });
    const resume = band.getByRole("button", { name: "Riprendi dal foglio 2", exact: true });
    await expect(band).toContainText("È uscito 1 foglio su 3, poi la stampante ha rifiutato il documento.");
    await resume.click();
    // L'editor si apre già sull'avanzamento, con il focus sul titolo; il secondo rifiuto lo ferma
    await expect(panel.getByRole("heading", { name: "Stampa in corso" })).toBeFocused();
    await expect(panel.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 15_000 });
    // Chiudendo, il focus torna su chi ha aperto l'editor
    await page.getByRole("main").getByRole("button", { name: "Chiudi", exact: true }).click();
    await expect(resume).toBeFocused();
    await resume.click();
    await finished(page);
    expect(await sentNames(page)).toEqual(["pagina 1 di 3", "pagina 2 di 3", "pagina 3 di 3"]);
  });

  test("scenario pronta: un file nuovo, dopo una stampa fallita, lascia andare la ripresa del vecchio", async ({ page }) => {
    await openPrint(page);
    await page.evaluate(() => window.__e2e.faults.push({ send: 2, error: { kind: "rejected", message: "documento non valido" } }));
    await printButton(page).click();
    await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 15_000 });

    // Alla Scrivania (da T6 con Chiudi, l'editor non ha la barra laterale): la
    // stampa fallita si può riprendere, quindi il risultato è ancora lì quando
    // arriva il file nuovo
    await goTo(page, "Scrivania");
    await chooseFiles(page, { name: "lettera.pdf", mimeType: "application/pdf", buffer: makePdf(2) });
    await expect(editorTitle(page, "lettera.pdf")).toBeVisible();
    await expectRows(page, ["1", "2"]);
    await expect(resumeRun(page)).toHaveCount(0);
    await expect(printButton(page)).toBeEnabled();
    await goTo(page, "Scrivania");
    await expect(page.getByRole("alert", { name: /non è finita$/ })).toHaveCount(0);
  });

  test("scenario pronta: il focus va sul nome del file aprendo, e torna sul riquadro chiudendo", async ({ page }) => {
    await openApp(page);
    await expect(zoneWord(page)).not.toHaveText("Un attimo");
    // Con la tastiera: il riquadro resta a fuoco mentre si sceglie il file
    const tile = printTile(page);
    await tile.focus();
    const chooser = page.waitForEvent("filechooser");
    await page.keyboard.press("Enter");
    await (await chooser).setFiles(pdf(2));
    await expect(editorTitle(page, "relazione.pdf")).toBeFocused();
    await page.getByRole("main").getByRole("button", { name: "Chiudi", exact: true }).click();
    await expect(tile).toBeFocused();
  });

  test("scenario pronta: Chiudi senza stampare torna alla Scrivania e dimentica il file", async ({ page }) => {
    await openPrint(page);
    await page.getByRole("main").getByRole("button", { name: "Chiudi", exact: true }).click();
    await expect(desk(page)).toBeVisible();
    await chooseFiles(page, pdf(2));
    await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
    await expectRows(page, ["1", "2"]);
  });
});
