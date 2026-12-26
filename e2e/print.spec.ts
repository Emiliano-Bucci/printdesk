// Stampa dall'editor: file veri resi da pdf.js nel browser, pagine inviate
// una alla volta, avanzamento, annulla ed errori.
import type { Page } from "@playwright/test";
import {
  A4_300DPI,
  cancelRun,
  chooseFiles,
  desk,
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
  optionSwitch,
  printButton,
  resumeRun,
  scanButton,
  scanPanelTitle,
  sentPages,
  setScenario,
  sheetsBox,
  statusLine,
  test,
  waitForCalls,
  zoneWord,
  editorClose,
  printTile,
} from "./fixtures";
import { printHeldAtSheet } from "./aiuti/scrivania";
import {
  expectStep,
  firstSheetWaiting,
  printTestSheet,
  rejectSheet,
  runPanel,
  runTitle,
  testQuestion,
  testSheetTitle,
  turnTitle,
} from "./aiuti/stampa";

/** Limite della stampante per un JPEG (jpeg-k-octets-supported) */
const MAX_JPEG_BYTES = 12_288 * 1024;


const choose = (page: Page, name: string, mimeType: string, buffer: Buffer) => chooseFiles(page, { name, mimeType, buffer });

/** Il riferimento della stampa in fondo al nome del lavoro: " · #3fa2" */
const TAG = / · #[0-9a-f]{4}$/;
const untagged = (name: string) => name.replace(TAG, "");

/** Il primo foglio è nella stampante e nessuno è ancora uscito */
const firstPageWaiting = (page: Page) => firstSheetWaiting(page);

test("PDF di 3 pagine in 2 copie: 6 JPEG A4 a 300 dpi, uno alla volta, nell'ordine 1-2-3, 1-2-3", async ({ page }) => {
  await openPrint(page);
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await page.getByRole("button", { name: "Una copia in più" }).click();
  await expect(sheetsBox(page)).toHaveText(
    "2 copie di 3 pagine, solo fronte, a colori: 6 fogli A4. Le copie escono già in ordine (1-3, 1-3).",
  );
  await expect(printButton(page)).toHaveText("Stampa 3 pagine × 2");
  await expect(printButton(page)).toBeEnabled();
  await printButton(page).click();

  await expect(page.getByRole("heading", { name: "Stampa in corso" })).toBeVisible();
  // La pillola nomina il file che stampa (T6: lo stato è nella pillola)
  await expect(zoneWord(page)).toHaveText("Stampa relazione.pdf");
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Sono usciti tutti e 6 i fogli")).toBeVisible();

  const pages = await sentPages(page);
  expect(pages[0].jobName).toMatch(TAG);
  expect(pages.map((p) => untagged(p.jobName))).toEqual([
    "relazione.pdf · pagina 1 di 3 · copia 1 di 2",
    "relazione.pdf · pagina 2 di 3 · copia 1 di 2",
    "relazione.pdf · pagina 3 di 3 · copia 1 di 2",
    "relazione.pdf · pagina 1 di 3 · copia 2 di 2",
    "relazione.pdf · pagina 2 di 3 · copia 2 di 2",
    "relazione.pdf · pagina 3 di 3 · copia 2 di 2",
  ]);
  for (const p of pages) {
    expect({ width: p.width, height: p.height }).toEqual(A4_300DPI);
    expect(p.bytes).toBeLessThanOrEqual(MAX_JPEG_BYTES);
    expect(p.options).toMatchObject({
      widthHmm: 21000,
      heightHmm: 29700,
      mediaType: "stationery",
      quality: "normal",
      color: true,
    });
  }
  await expectBackendHealthy(page);
});

test("una pagina parte solo quando la precedente è uscita", async ({ page }) => {
  await openPrint(page);
  await holdJobs(page, true);
  await printButton(page).click();

  await expect(firstPageWaiting(page)).toBeVisible({ timeout: 10_000 });
  // Ferma sulla prima: l'app continua a leggerne lo stato, ma nessuna altra pagina parte
  await waitForCalls(page, "print_job_status", 4);
  expect(await sentPages(page)).toHaveLength(1);

  await holdJobs(page, false);
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
  expect(await sentPages(page)).toHaveLength(3);
  await expectBackendHealthy(page);
});

test("foto orizzontale in bianco e nero, qualità alta: girata su A4", async ({ page }) => {
  await openPrint(page);
  await choose(page, "mare.png", "image/png", makePng(1200, 800));
  await expect(editorTitle(page, "mare.png")).toBeVisible();
  await page.getByRole("group", { name: "Colore" }).getByRole("button", { name: "Bianco e nero" }).click();
  await openMoreOptions(page);
  await page.getByRole("group", { name: "Qualità" }).getByRole("button", { name: "Alta" }).click();
  await printButton(page).click();

  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Il foglio è uscito")).toBeVisible();
  const [sent, ...rest] = await sentPages(page);
  expect(rest).toEqual([]);
  expect({ width: sent.width, height: sent.height }).toEqual(A4_300DPI);
  expect(sent.jobName).toMatch(/^mare\.png · #[0-9a-f]{4}$/);
  expect(sent.options).toMatchObject({ color: false, quality: "high", widthHmm: 21000, heightHmm: 29700 });
});

test("annulla: il lavoro in corso si annulla e le altre pagine non partono", async ({ page }) => {
  await openPrint(page);
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(firstPageWaiting(page)).toBeVisible({ timeout: 10_000 });

  await cancelRun(page).click();
  await expect(page.getByRole("heading", { name: "Stampa annullata" })).toBeVisible();
  await expect(page.getByText("Non è uscito nessun foglio")).toBeVisible();

  const pages = await sentPages(page);
  expect(pages).toHaveLength(1);
  expect(await page.evaluate(() => window.__e2e.canceled)).toEqual([pages[0].jobId]);
  await expectBackendHealthy(page);
});

test("la carta finisce durante la stampa: pausa a parole, poi riparte da sola", async ({ page }) => {
  await openPrint(page);
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(firstPageWaiting(page)).toBeVisible({ timeout: 10_000 });

  await setScenario(page, "carta-finita");
  await expect(page.getByRole("heading", { name: "Stampa in pausa" })).toBeVisible({ timeout: 3_000 });
  await expect(page.getByText("Carta finita").first()).toBeVisible();
  await expect(zoneWord(page)).toHaveText("Serve carta");
  // La stampa è sospesa, non fallita: si può ancora annullare
  await expect(cancelRun(page)).toBeVisible();

  await setScenario(page, "pronta");
  await holdJobs(page, false);
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
  expect(await sentPages(page)).toHaveLength(3);
});

test("la stampante rifiuta il lavoro: errore a parole", async ({ page }) => {
  await openPrint(page, { scenario: "stampa-rifiutata" });
  await printButton(page).click();

  const result = page.getByRole("alert").filter({ hasText: "La stampante ha rifiutato il foglio 1" });
  await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 10_000 });
  await expect(result).toContainText("non accetta queste opzioni");
  await expect(page.getByRole("button", { name: "Riprova" })).toBeVisible();
  expect(await sentPages(page)).toHaveLength(0);
});

test("la stampante smette di rispondere durante la stampa: lo dice, poi riprende", async ({ page }) => {
  await openPrint(page);
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(firstPageWaiting(page)).toBeVisible({ timeout: 10_000 });

  await setScenario(page, "non-risponde");
  await expect(zoneWord(page)).toHaveText("Non risponde", { timeout: 5_000 });
  await expect(page.getByText("La stampante non risponde").first()).toBeVisible();

  await setScenario(page, "pronta");
  await holdJobs(page, false);
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
});

test("un file che non è un PDF valido: lo dice prima di usare la carta", async ({ page }) => {
  await openPrint(page);
  await choose(page, "rotto.pdf", "application/pdf", Buffer.from("%PDF-1.4\nnon proprio un pdf"));
  await expect(page.getByText(/^Non riesco ad aprire/)).toBeVisible({ timeout: 10_000 });
  await expect(printButton(page)).toBeDisabled();
  // La fascia sopra l'anteprima ha il rimedio
  const another = page.getByRole("alert", { name: "Questo file non si può stampare" }).getByRole("button", { name: "Scegli un altro file" });
  await expect(another).toBeEnabled();
  expect(await sentPages(page)).toHaveLength(0);

  // Il pulsante se ne va con la fascia: il fuoco passa al titolo, non si perde
  await another.focus();
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await chooser).setFiles({ name: "buono.pdf", mimeType: "application/pdf", buffer: makePdf(2) });
  await expect(another).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "buono.pdf" })).toBeFocused();
});

test("editor: niente si sposta dalla scelta del file alla fine", async ({ page }) => {
  await openPrint(page);
  await expect(printButton(page)).toBeEnabled();
  await expectNoLayoutShift(page);

  await printButton(page).click();
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
  await expectNoLayoutShift(page);
});

/** Il pulsante principale del risultato */
const resultButton = (page: Page, name: string | RegExp) => page.getByRole("main").getByRole("button", { name });

test("stampante occupata da un altro lavoro: aspetta, lo dice e riprova la stessa pagina", async ({ page }) => {
  await openPrint(page);
  await page.evaluate(() => {
    const busy = { kind: "busy" as const, message: "la stampante è occupata (codice IPP 0x0507)" };
    window.__e2e.faults.push({ send: 2, error: busy }, { send: 3, error: busy });
  });
  await printButton(page).click();

  await expect(page.getByText("La stampante sta finendo un altro lavoro: riprovo da solo").first()).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
  const pages = await sentPages(page);
  expect(pages.map((p) => untagged(p.jobName))).toEqual([
    "relazione.pdf · pagina 1 di 3",
    "relazione.pdf · pagina 2 di 3",
    "relazione.pdf · pagina 3 di 3",
  ]);
  await expectBackendHealthy(page);
});

test("la stampante sta già stampando per un altro computer: lo dice prima di partire", async ({ page }) => {
  await openPrint(page, { scenario: "in-stampa" });
  await expect(page.getByText(/La stampante sta finendo un altro lavoro: la tua stampa partirà dopo\./)).toBeVisible();
  await expect(printButton(page)).toBeEnabled();
});

test("pagina 2 di 3 rifiutata: Riprendi da pagina 2 manda solo la 2 e la 3", async ({ page }) => {
  await openPrint(page);
  await page.evaluate(() => {
    window.__e2e.faults.push({ send: 2, error: { kind: "rejected", message: "documento non valido" } });
  });
  await printButton(page).click();

  await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 15_000 });
  await expectStep(page, "Fogli usciti", "da fare", "1 di 3");
  // Il motivo della stampante, in una riga che si vede e si può copiare
  const reason = runPanel(page).getByRole("alert").getByText("La pagina 2 non è partita: documento non valido", { exact: true });
  await expect(reason).toBeVisible();
  await reason.click({ clickCount: 3 });
  expect(await page.evaluate(() => getSelection()?.toString())).toContain("documento non valido");
  await expect(resultButton(page, "Torna alle opzioni")).toBeVisible();
  await resumeRun(page, "Riprendi dal foglio 2").click();

  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Sono usciti tutti e 3 i fogli")).toBeVisible();
  const pages = await sentPages(page);
  expect(pages.map((p) => untagged(p.jobName))).toEqual([
    "relazione.pdf · pagina 1 di 3",
    "relazione.pdf · pagina 2 di 3",
    "relazione.pdf · pagina 3 di 3",
  ]);
  // Stesso riferimento: la ripresa è la stessa stampa
  expect(new Set(pages.map((p) => p.jobName.match(TAG)?.[0])).size).toBe(1);
  await expectBackendHealthy(page);
});

test("la stampante interrompe la pagina 2 (aborted): si ferma e si riprende da lì", async ({ page }) => {
  await openPrint(page);
  await page.evaluate(() => window.__e2e.abortPages.push(2));
  await printButton(page).click();

  await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/La stampante ha interrotto la pagina 2: errore interno della stampante/)).toBeVisible();
  expect(await sentPages(page)).toHaveLength(2);
  await resumeRun(page, "Riprendi dal foglio 2").click();
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
  expect((await sentPages(page)).map((p) => untagged(p.jobName))).toEqual([
    "relazione.pdf · pagina 1 di 3",
    "relazione.pdf · pagina 2 di 3",
    "relazione.pdf · pagina 2 di 3",
    "relazione.pdf · pagina 3 di 3",
  ]);
});

test("pagina accettata ma senza risposta: la ritrova fra i lavori e non la manda due volte", async ({ page }) => {
  await openPrint(page);
  await page.evaluate(() => {
    window.__e2e.faults.push({
      send: 2,
      accepted: true,
      error: { kind: "unreachable", message: "la stampante non risponde (operation timed out)" },
    });
  });
  await printButton(page).click();

  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
  expect(await sentPages(page)).toHaveLength(3);
  const finds = await page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "find_print_job").length);
  expect(finds).toBeGreaterThanOrEqual(1);
  await expectBackendHealthy(page);
});

test("pagina senza risposta e non ritrovata: dice che potrebbe essere partita", async ({ page }) => {
  await openPrint(page);
  await page.evaluate(() => {
    window.__e2e.faults.push({
      send: 2,
      error: { kind: "unreachable", message: "la stampante non risponde (operation timed out)" },
    });
  });
  await printButton(page).click();

  await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/^La pagina 2 potrebbe essere partita/)).toBeVisible();
  await expect(page.getByText(/non è partita/)).toHaveCount(0);
  await expect(resumeRun(page, "Riprendi dal foglio 2")).toBeVisible();
});

test("dopo una pagina senza risposta la scansione aspetta la stampante, e lo dice", async ({ page }) => {
  await openPrint(page);
  await page.evaluate(() => {
    window.__e2e.faults.push({
      send: 1,
      error: { kind: "unreachable", message: "la stampante non risponde (operation timed out)" },
    });
  });
  await printButton(page).click();
  await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 20_000 });

  // La pagina forse è nella stampante: appena cercata, la scansione non parte.
  // Il riquadro Scansiona porta all'editor in modalità scansione (T6): la stampa finita male se ne va
  await goTo(page, "Scansione");
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
  await scanButton(page).click();
  await expect(statusLine(page)).toHaveText("La stampante sta stampando: la scansione può partire quando ha finito.");
  // Nessuno la segue più (FOLLOWED): forse sta finendo l'ultima pagina
  await page.evaluate(() => window.__e2e.ageActivity(10_000));
  await scanButton(page).click();
  await expect(statusLine(page)).toHaveText("La stampante sta ancora finendo l'ultima pagina: riprova tra poco.");
  // Passato il LEASE la scansione parte, e la pagina arriva nella colonna
  await page.evaluate(() => window.__e2e.ageActivity(30_000));
  await scanButton(page).click();
  await expect(page.getByRole("region", { name: "Pagine" }).getByRole("button", { name: "Mostra la pagina 1" })).toBeVisible({
    timeout: 10_000,
  });
  expect(await page.evaluate(() => window.__e2e.scans.length)).toBe(1);
});

test("una scansione in corso ferma la stampa a parole, poi si riprova", async ({ page }) => {
  await openPrint(page);
  await page.evaluate(() => window.__e2e.holdScanner(true));
  await printButton(page).click();

  await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("La pagina 1 non è partita: c'è una scansione in corso. Riprova quando è finita.")).toBeVisible();
  expect(await sentPages(page)).toEqual([]);
  await page.evaluate(() => window.__e2e.holdScanner(false));
  await resultButton(page, "Riprova").click();
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
  expect(await sentPages(page)).toHaveLength(3);
  await expectBackendHealthy(page);
});

test("Torna alle opzioni riporta al pannello Stampa con lo stesso file", async ({ page }) => {
  await openPrint(page, { scenario: "stampa-rifiutata" });
  await printButton(page).click();
  await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 10_000 });
  await resultButton(page, "Torna alle opzioni").click();
  await expect(page.getByRole("tab", { name: "Stampa", selected: true })).toBeVisible();
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect(printButton(page)).toBeEnabled();
});

test("carta finita segnalata come avviso leggero durante una pagina: pausa subito", async ({ page }) => {
  await openPrint(page);
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(firstPageWaiting(page)).toBeVisible({ timeout: 10_000 });

  await setScenario(page, "carta-finita-in-stampa");
  await expect(page.getByRole("heading", { name: "Stampa in pausa" })).toBeVisible({ timeout: 3_000 });
  await expect(page.locator("[data-band] [data-part=text]").first()).toHaveText("Metti fogli A4 nel vassoio. La stampa riparte dal foglio 1.");

  await setScenario(page, "pronta");
  await holdJobs(page, false);
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
});

test("scegliere un file mentre il precedente si apre: vince l'ultimo", async ({ page }) => {
  await openPrint(page);
  await chooseFiles(page, { name: "lungo.pdf", mimeType: "application/pdf", buffer: makePdf(40) });
  await chooseFiles(page, { name: "breve.pdf", mimeType: "application/pdf", buffer: makePdf(2) });
  await expect(sheetsBox(page)).toHaveText("2 pagine, solo fronte, a colori: 2 fogli A4.", { timeout: 10_000 });
  await expect(page.getByText("lungo.pdf")).toHaveCount(0);
  // Il primo, finito dopo, non prende il posto del secondo
  await page.waitForTimeout(1_500);
  await expect(editorTitle(page, "breve.pdf")).toBeVisible();
  await expect(sheetsBox(page)).toHaveText("2 pagine, solo fronte, a colori: 2 fogli A4.");
});

test("durante una stampa non si scansiona: Scansiona porta alla stampa; finita, alla modalità scansione", async ({ page }) => {
  await openPrint(page);
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(firstPageWaiting(page)).toBeVisible({ timeout: 10_000 });

  // Il riquadro Scansiona riporta all'editor con la stampa, come Stampa un file (T6)
  await goTo(page, "Scansione");
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect(firstPageWaiting(page)).toBeVisible();
  await expect(scanPanelTitle(page)).toHaveCount(0);

  // Finita la stampa, il riquadro apre la modalità scansione: Scansiona acceso, senza motivo
  await holdJobs(page, false);
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
  await goTo(page, "Scansione");
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
  await expect(statusLine(page)).toHaveText("Metti il foglio sul vetro a faccia in giù, contro l'angolo con la freccia.");
  await expect(scanButton(page)).not.toHaveAttribute("title");
  await expectBackendHealthy(page);
});

test("durante una stampa l'IP a mano resta al suo posto, spento, con il motivo", async ({ page }) => {
  await openPrint(page);
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(firstPageWaiting(page)).toBeVisible({ timeout: 10_000 });

  await setScenario(page, "non-risponde");
  await goTo(page, "Stampanti");
  await expect(zoneWord(page)).toHaveText("Non risponde", { timeout: 5_000 });
  const manual = page.locator("form").filter({ hasText: "Inserisci IP a mano" });
  await expect(manual).toContainText("Non durante una stampa");
  await expect(manual.getByLabel("Indirizzo IP o nome della stampante")).toBeDisabled();
  await expect(manual.getByRole("button", { name: "Collega" })).toBeDisabled();
  await expect(manual.getByRole("button", { name: "Collega" })).toHaveAttribute("title", "Non durante una stampa");
  expect(await page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "parse_printer_address").length)).toBe(0);

  await setScenario(page, "pronta");
  // Durante la stampa il riquadro riporta all'editor con l'avanzamento, non alla scelta del file
  await goTo(page, "Stampa");
  await holdJobs(page, false);
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
});

// ——— T16: la stampa in corso, le sue pause e la fine (tavole cp/editor-incorso,
// -pausa, -girafogli, -foglioprova, -finita e -nonriuscita, catalogo stampa.md) ———

const panelButton = (page: Page, name: string) => runPanel(page).getByRole("button", { name, exact: true });
/** Quante volte l'app ha letto lo stato della stampante */
const countStatus = (page: Page) => page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "printer_status").length);
/** La riga sotto l'anteprima: dov'è arrivata la stampa */
const underPreview = (page: Page, text: string) => page.getByRole("region", { name: "Anteprima" }).getByText(text, { exact: true });
/** La barra sopra l'anteprima è sbiadita solo mentre si stampa o in pausa */
const expectToolbar = async (page: Page, opacity: string) => {
  const bar = page.getByRole("toolbar", { name: "Pagina sul foglio" });
  await expect(bar).toHaveCSS("opacity", opacity);
  await expect(bar.getByRole("button", { name: "Ritaglia" })).toBeDisabled();
};

test("stampa: in corso — i tre passi con il loro stato, la nota sulla finestra e Annulla la stampa", async ({ page }) => {
  await openApp(page);
  await printHeldAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });

  await expect(runTitle(page, "Stampa in corso")).toBeVisible();
  await expect(runPanel(page).getByText("relazione.pdf", { exact: true })).toBeVisible();
  await expect(runPanel(page).getByText("3 pagine, a colori, A4", { exact: true })).toBeVisible();
  await expectStep(page, "Pagine pronte", "fatto", "3 di 3");
  await expectStep(page, "Inviate alla stampante", "in corso", "Foglio 2 di 3");
  await expectStep(page, "Fogli usciti", "da fare", "1 di 3");
  await expect(
    runPanel(page).getByText(
      "Puoi tornare alla Scrivania: la stampa continua e la segui dalla pillola in alto. Tieni PrintDesk aperto finché tutte le pagine sono state inviate.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(panelButton(page, "Annulla la stampa")).toBeEnabled();
  await expect(underPreview(page, "Sta stampando il foglio 2")).toBeVisible();
  await expectToolbar(page, "0.45");

  // Come dice la nota: alla Scrivania la stampa va avanti, e la pillola la segue
  await page.getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(desk(page)).toBeVisible();
  await expect(zoneWord(page)).toHaveText("Stampa relazione.pdf");
  await holdJobs(page, false);
  await expect(zoneWord(page)).toHaveText("Pronta", { timeout: 15_000 });
  expect((await sentPages(page)).map((p) => untagged(p.jobName))).toEqual([1, 2, 3].map((n) => `relazione.pdf · pagina ${n} di 3`));
  await expectBackendHealthy(page);
});

test("stampa con lo zoom al 200%: durante e dopo si vede il foglio intero", async ({ page }) => {
  await openPrint(page);
  const zoomIn = page.getByRole("button", { name: "Ingrandisci" });
  while (await zoomIn.isEnabled()) await zoomIn.click();
  await expect(page.getByRole("button", { name: "Zoom 200%: mostra tutto il foglio" })).toBeVisible();
  const preview = page.getByRole("region", { name: "Anteprima" });
  /** Il foglio sta tutto fra la barra e la riga sotto */
  const whole = async () => {
    const [sheet, room] = [await preview.getByRole("img").boundingBox(), await preview.boundingBox()];
    return !!sheet && !!room && sheet.y >= room.y && sheet.y + sheet.height <= room.y + room.height && sheet.x >= room.x && sheet.x + sheet.width <= room.x + room.width;
  };
  await expect(preview.getByRole("img")).toBeVisible();
  expect(await whole()).toBe(false);

  await holdJobs(page, true);
  await printButton(page).click();
  await expect(underPreview(page, "Sta stampando il foglio 1")).toBeVisible({ timeout: 10_000 });
  await expect.poll(whole).toBe(true);
  await holdJobs(page, false);
  await expect(runTitle(page, "Stampa finita")).toBeVisible({ timeout: 15_000 });
  await expect.poll(whole).toBe(true);
});

/** Le pause che non sono la carta: lo scenario, la fascia e il rimedio (nessuno: lo sportello si chiude e basta) */
const PAUSES = [
  { scenario: "coperchio-aperto", title: "Sportello aperto", fix: null },
  { scenario: "carta-inceppata", title: "Carta inceppata", fix: "Fatto, controlla" },
  { scenario: "cartuccia-mancante", title: "Manca la cartuccia a colori", fix: "Fatto, controlla" },
  { scenario: "non-risponde", title: "La stampante non risponde", fix: "Riprova ora" },
  { scenario: "stampa-bloccata", title: "La stampante non stampa", fix: "Riprova ora" },
] as const;

for (const { scenario, title, fix } of PAUSES) {
  test(`stampa in pausa, ${scenario}: la fascia «${title}», il suo rimedio, e poi riparte`, async ({ page }) => {
    await openApp(page);
    await printHeldAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
    // Il foglio 2 è già nella stampante, non più in viaggio
    await expectStep(page, "Inviate alla stampante", "in corso", "Foglio 2 di 3");
    // Senza risposta la stampa si arrende dopo un po': qui aspetta di più
    await page.evaluate(() => (window.__e2e.slowGiveUp = true));
    await setScenario(page, scenario);

    await expect(runTitle(page, "Stampa in pausa")).toBeVisible({ timeout: 10_000 });
    await expect(runPanel(page).getByRole("alert", { name: title, exact: true })).toBeVisible();
    await expectStep(page, "Fogli usciti", "fermo", "In pausa: 1 di 3");
    await expect(panelButton(page, "Annulla")).toBeEnabled();
    const buttons = runPanel(page).getByRole("button");
    await expect(buttons).toHaveText(fix ? ["Annulla", fix] : ["Annulla"]);

    await setScenario(page, "pronta");
    await holdJobs(page, false);
    await expect(runTitle(page, "Stampa finita")).toBeVisible({ timeout: 20_000 });
    expect(await sentPages(page)).toHaveLength(3);
  });
}

test("stampa: in pausa — il passo fermo in rosso, la fascia Carta finita, Annulla e Ho messo la carta", async ({ page }) => {
  await openApp(page);
  await printHeldAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
  await setScenario(page, "carta-finita-in-stampa");

  await expect(runTitle(page, "Stampa in pausa")).toBeVisible({ timeout: 5_000 });
  await expectStep(page, "Inviate alla stampante", "fatto", "Foglio 2 di 3");
  await expectStep(page, "Fogli usciti", "fermo", "In pausa: 1 di 3");
  const band = runPanel(page).getByRole("alert", { name: "Carta finita", exact: true });
  await expect(band).toContainText("Metti fogli A4 nel vassoio. La stampa riparte dal foglio 2.");
  await expect(runPanel(page).getByText("Tieni PrintDesk aperto finché tutte le pagine sono state inviate.", { exact: true })).toBeVisible();
  await expect(panelButton(page, "Annulla")).toBeEnabled();
  await expect(underPreview(page, "In pausa al foglio 2")).toBeVisible();
  await expectToolbar(page, "0.45");

  // Ho messo la carta rilegge lo stato: finché il vassoio è vuoto la pausa resta
  const reads = await countStatus(page);
  await panelButton(page, "Ho messo la carta").click();
  await expect.poll(() => countStatus(page)).toBeGreaterThan(reads);
  await expect(runTitle(page, "Stampa in pausa")).toBeVisible();
  await setScenario(page, "pronta");
  await holdJobs(page, false);
  await expect(runTitle(page, "Stampa finita")).toBeVisible({ timeout: 15_000 });
  expect(await sentPages(page)).toHaveLength(3);
});

test("stampa: gira i fogli — I fronti sono stampati, il disegno, le tre istruzioni e i due pulsanti", async ({ page }) => {
  await openPrint(page);
  await openMoreOptions(page);
  await optionSwitch(page, "Fronte e retro").click();
  await printButton(page).click();

  await expect(turnTitle(page)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("img", { name: "I fogli tornano nel vassoio con il lato bianco in alto" })).toBeVisible();
  const steps = page.getByRole("main").getByRole("list", { name: "Come rimettere i fogli" });
  await expect(steps).toHaveCSS("list-style-type", "none");
  await expect(steps.getByRole("listitem")).toHaveText([
    "1Aspetta che escano tutti e 2 i fogli, poi prendili insieme senza cambiarne l'ordine.",
    "2Togli la carta rimasta nel vassoio.",
    "3Rimetti i fogli con il lato bianco in alto e il bordo alto delle pagine verso la stampante.",
  ]);
  await expect(runTitle(page, "Fronte e retro")).toBeVisible();
  await expect(runPanel(page).getByText("3 pagine su 2 fogli", { exact: true })).toBeVisible();
  await expectStep(page, "Fronti stampati", "fatto", "2 fogli");
  await expectStep(page, "Gira i fogli", "in corso", "Aspetto te");
  await expectStep(page, "Retro", "da fare", "2 fogli");
  await expect(panelButton(page, "Non stampare i retro")).toBeEnabled();
  await panelButton(page, "Ho rimesso i fogli, stampa i retro").click();
  await expect(runTitle(page, "Stampa finita")).toBeVisible({ timeout: 15_000 });
  await expect(runPanel(page).getByText("Sono usciti tutti e 2 i fogli, fronte e retro", { exact: true })).toBeVisible();
});

test("stampa: foglio di prova — le due domande a bottoni, Salva, Ristampa la prova e Non ora", async ({ page }) => {
  await openPrint(page);
  await printTestSheet(page);

  await expect(testSheetTitle(page)).toBeVisible();
  const center = page.getByRole("main");
  const behind = testQuestion(page, "Dietro all'1 c'è il numero…");
  // Sul foglio di prova dietro all'1 ci può essere il 2 o il 4, mai il 3 (che è l'altro fronte)
  await expect(behind.getByRole("button")).toHaveText(["2", "4", "Nessuno"]);
  const arrow = testQuestion(page, "La freccia del 2 punta in alto, come quella dell'1?");
  await expect(arrow.getByRole("button")).toHaveText(["Sì, è dritta", "No, è capovolta"]);
  const save = center.getByRole("button", { name: "Salva", exact: true });
  await expect(save).toBeDisabled();
  await expect(center.getByRole("button", { name: "Ristampa la prova", exact: true })).toBeEnabled();
  await expect(runTitle(page, "Foglio di prova")).toBeVisible();
  await expectStep(page, "Prova stampata", "fatto", "2 fogli");
  await expectStep(page, "Le tue risposte", "in corso", "0 su 2");

  await behind.getByRole("button", { name: "2" }).click();
  await expectStep(page, "Le tue risposte", "in corso", "1 su 2");
  await arrow.getByRole("button", { name: "Sì, è dritta" }).click();
  await expectStep(page, "Le tue risposte", "fatto", "2 su 2");
  await expect(save).toBeEnabled();
  await center.getByRole("button", { name: "Non ora", exact: true }).click();
  await expect(printButton(page)).toBeEnabled();
  expect(await page.evaluate(() => localStorage.getItem("printdesk.duplex"))).toBeNull();
});

test("Ristampa la prova usa le risposte ma non le salva: con Non ora la calibrazione resta quella di prima", async ({ page }) => {
  await openPrint(page);
  await printTestSheet(page);
  await testQuestion(page, "Dietro all'1 c'è il numero…").getByRole("button", { name: "4" }).click();
  await testQuestion(page, /^La freccia del 4/).getByRole("button", { name: "Sì, è dritta" }).click();
  await page.getByRole("button", { name: "Ristampa la prova", exact: true }).click();
  await expect(turnTitle(page)).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Ho rimesso i fogli, stampa i retro" }).click();
  await expect(testSheetTitle(page)).toBeVisible({ timeout: 15_000 });
  // La seconda prova manda i retro al contrario, come dicono le risposte
  const names = (await sentPages(page)).map((p) => untagged(p.jobName).replace("Foglio di prova fronte-retro · ", ""));
  expect(names).toEqual([1, 3, 2, 4, 1, 3, 4, 2].map((n) => `pagina ${n} di 4`));
  await page.getByRole("button", { name: "Non ora", exact: true }).click();
  await expect(printButton(page)).toBeEnabled();
  expect(await page.evaluate(() => localStorage.getItem("printdesk.duplex"))).toBeNull();
});

test("la prova ristampata esce bene: solo Salva la registra, con Non ora resta la calibrazione vecchia", async ({ page }) => {
  // Quattro fogli di prova di fila
  test.slow();
  const center = page.getByRole("main");
  const answer = async (behind: "2" | "4") => {
    await testQuestion(page, "Dietro all'1 c'è il numero…").getByRole("button", { name: behind }).click();
    await testQuestion(page, new RegExp(`^La freccia del ${behind}`)).getByRole("button", { name: "Sì, è dritta" }).click();
  };
  /** 4 e «Sì», ristampa, 2 e «Sì»: la nuova prova va bene ma non è ancora salvata */
  const fixAndRetry = async () => {
    await answer("4");
    await center.getByRole("button", { name: "Ristampa la prova", exact: true }).click();
    await expect(turnTitle(page)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Ho rimesso i fogli, stampa i retro" }).click();
    await expect(testSheetTitle(page)).toBeVisible({ timeout: 15_000 });
    await answer("2");
    await expect(center.getByText("Ora esce bene: premi Salva per usarlo nelle prossime stampe.", { exact: true })).toBeVisible();
  };
  const saved = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("printdesk.duplex") ?? "{}")));

  await openPrint(page);
  await printTestSheet(page);
  await fixAndRetry();
  expect(await saved()).toEqual([]);
  await center.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(printButton(page)).toBeEnabled();
  expect(await saved()).toEqual([{ reverse: true, upsideDown: false, checked: true }]);

  await openMoreOptions(page);
  await page.getByRole("button", { name: "Rifai il foglio di prova" }).click();
  await expect(turnTitle(page)).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Ho rimesso i fogli, stampa i retro" }).click();
  await expect(testSheetTitle(page)).toBeVisible({ timeout: 15_000 });
  await fixAndRetry();
  await center.getByRole("button", { name: "Non ora", exact: true }).click();
  await expect(printButton(page)).toBeEnabled();
  expect(await saved()).toEqual([{ reverse: true, upsideDown: false, checked: true }]);
});

test("Stampa un altro file apre la scelta del file: annullata si resta sul risultato, scelto si apre", async ({ page }) => {
  /** Il testo del titolo che ha il fuoco */
  const focused = () => page.evaluate(() => (document.activeElement?.matches("h1, h2, h3") ? document.activeElement.textContent : null));
  await openPrint(page);
  const fromDesk = await focused();
  expect(fromDesk).toBe("relazione.pdf");
  await rejectSheet(page, 2);
  await printButton(page).click();
  // Anche accanto a Riprendi
  await expect(resumeRun(page, "Riprendi dal foglio 2")).toBeVisible({ timeout: 15_000 });
  const another = panelButton(page, "Stampa un altro file");
  const opened = page.waitForEvent("filechooser");
  await another.click();
  await (await opened).setFiles([]);
  await expect(runTitle(page, "Stampa non riuscita")).toBeVisible();
  await expect(resumeRun(page, "Riprendi dal foglio 2")).toBeEnabled();

  const again = page.waitForEvent("filechooser");
  await another.click();
  await (await again).setFiles({ name: "altro.pdf", mimeType: "application/pdf", buffer: makePdf(2) });
  await expect(editorTitle(page, "altro.pdf")).toBeVisible();
  await expect(printButton(page)).toHaveText("Stampa 2 pagine");
  await expect(runTitle(page, "Stampa non riuscita")).toHaveCount(0);
  // Il fuoco come aprendo il file dalla Scrivania: sul nome del documento
  await expect.poll(focused).toBe("altro.pdf");
  // E chiudendo torna al riquadro da cui si era partiti
  await editorClose(page).click();
  await expect(printTile(page)).toBeFocused();
});

test("stampa: finita — quanti fogli sono usciti, se è in Documenti, Fatto, Stampa un altro file e Torna alle opzioni", async ({ page }) => {
  await openPrint(page);
  await printButton(page).click();

  await expect(runTitle(page, "Stampa finita")).toBeVisible({ timeout: 20_000 });
  await expect(runPanel(page).getByText("Sono usciti tutti e 3 i fogli", { exact: true })).toBeVisible();
  await expect(runPanel(page).getByText("Salvata in Documenti: la ristampi uguale quando vuoi.", { exact: true })).toBeVisible();
  for (const title of ["Pagine pronte", "Inviate alla stampante", "Fogli usciti"]) await expectStep(page, title, "fatto", "3 di 3");
  await expect(underPreview(page, "3 fogli stampati")).toBeVisible();
  // Finita la stampa la barra non è più sbiadita, ma resta spenta
  await expectToolbar(page, "1");
  await expect(panelButton(page, "Stampa un altro file")).toBeEnabled();
  await panelButton(page, "Torna alle opzioni").click();
  await expect(printButton(page)).toBeEnabled();
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();

  await printButton(page).click();
  await expect(runTitle(page, "Stampa finita")).toBeVisible({ timeout: 20_000 });
  await panelButton(page, "Fatto").click();
  await expect(desk(page)).toBeVisible();
});

test("stampa: non riuscita — il passo fermo, la fascia con il motivo e Riprendi dal foglio 2", async ({ page }) => {
  await openPrint(page);
  await rejectSheet(page, 2);
  await printButton(page).click();

  await expect(runTitle(page, "Stampa non riuscita")).toBeVisible({ timeout: 15_000 });
  await expectStep(page, "Inviate alla stampante", "fermo", "Rifiutata al foglio 2");
  await expectStep(page, "Fogli usciti", "da fare", "1 di 3");
  const band = runPanel(page).getByRole("alert", { name: "La stampante ha rifiutato il foglio 2", exact: true });
  await expect(band).toContainText("Riprendi da lì: il foglio 1 non si ristampa.");
  await expect(band).toContainText("la stampante non accetta queste opzioni o questo formato (codice IPP 0x040B)");
  await expect(band).not.toContainText("pesanti");
  await expect(underPreview(page, "Fermata al foglio 2")).toBeVisible();
  await expectToolbar(page, "1");
  await expect(panelButton(page, "Torna alle opzioni")).toBeEnabled();
  await panelButton(page, "Riprendi dal foglio 2").click();
  await expect(runTitle(page, "Stampa finita")).toBeVisible({ timeout: 15_000 });
  // Il foglio 1 non è uscito due volte
  expect((await sentPages(page)).map((p) => untagged(p.jobName))).toEqual([
    "relazione.pdf · pagina 1 di 3",
    "relazione.pdf · pagina 2 di 3",
    "relazione.pdf · pagina 3 di 3",
  ]);
});
