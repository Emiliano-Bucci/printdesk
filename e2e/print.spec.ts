// Stampa: file veri resi da pdf.js nel browser, pagine inviate una alla volta,
// avanzamento, annulla ed errori.
import type { Page } from "@playwright/test";
import {
  A4_300DPI,
  expect,
  expectBackendHealthy,
  expectNoLayoutShift,
  goTo,
  holdJobs,
  makePdf,
  makePng,
  openApp,
  printButton,
  restartLayoutWatch,
  scanButton,
  sentPages,
  setScenario,
  statusLine,
  test,
  waitForCalls,
  zoneWord,
} from "./fixtures";

/** Limite della stampante per un JPEG (jpeg-k-octets-supported) */
const MAX_JPEG_BYTES = 12_288 * 1024;

async function openPrint(page: Page, scenario: Parameters<typeof openApp>[1] = {}) {
  await openApp(page, scenario);
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await page.getByText("Stampa un file").click();
  await expect(page.getByRole("heading", { name: "Stampa", exact: true })).toBeVisible();
  // Dallo stato alla stampa la zona si stringe (voluto, dopo un clic): da qui in poi niente si muove
  await restartLayoutWatch(page);
}


/** Il riepilogo sopra il pulsante, quando il file è pronto */
const summaryText = (page: Page, text: string) => page.getByRole("main").getByText(text, { exact: true });

const choose = (page: Page, name: string, mimeType: string, buffer: Buffer) =>
  page.locator('input[type="file"]').setInputFiles({ name, mimeType, buffer });

const pdf3 = makePdf(3);

/** Il riferimento della stampa in fondo al nome del lavoro: " · #3fa2" */
const TAG = / · #[0-9a-f]{4}$/;
const untagged = (name: string) => name.replace(TAG, "");

/** La prima pagina è nella stampante e nessun foglio è ancora uscito */
const firstPageWaiting = (page: Page) => page.getByText(/^0 di 3 fogli stampati · pagina 1/);

test("PDF di 3 pagine in 2 copie: 6 JPEG A4 a 300 dpi, uno alla volta, nell'ordine 1-2-3, 1-2-3", async ({ page }) => {
  await openPrint(page);
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
  await expect(page.getByText("relazione.pdf")).toBeVisible();
  await page.getByRole("button", { name: "Una copia in più" }).click();
  await expect(summaryText(page, "3 pagine · 2 copie · a colori · A4 · carta comune")).toBeVisible();
  await expect(printButton(page)).toBeEnabled();
  await printButton(page).click();

  await expect(page.getByRole("heading", { name: "Stampa in corso" })).toBeVisible();
  await expect(zoneWord(page)).toHaveText("In stampa.");
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Sono usciti tutti i 6 fogli.")).toBeVisible();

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
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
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

test("foto orizzontale in bianco e nero, qualità migliore: girata su A4", async ({ page }) => {
  await openPrint(page);
  await choose(page, "mare.png", "image/png", makePng(1200, 800));
  await page.getByRole("group", { name: "Colore" }).getByRole("button", { name: "Bianco e nero" }).click();
  await page.getByRole("group", { name: "Qualità" }).getByRole("button", { name: "Migliore" }).click();
  await printButton(page).click();

  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Il foglio è uscito.")).toBeVisible();
  const [sent, ...rest] = await sentPages(page);
  expect(rest).toEqual([]);
  expect({ width: sent.width, height: sent.height }).toEqual(A4_300DPI);
  expect(sent.jobName).toMatch(/^mare\.png · #[0-9a-f]{4}$/);
  expect(sent.options).toMatchObject({ color: false, quality: "high", widthHmm: 21000, heightHmm: 29700 });
});

test("annulla: il lavoro in corso si annulla e le altre pagine non partono", async ({ page }) => {
  await openPrint(page);
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(firstPageWaiting(page)).toBeVisible({ timeout: 10_000 });

  await page.getByRole("button", { name: "Annulla stampa" }).click();
  await expect(page.getByRole("heading", { name: "Stampa annullata" })).toBeVisible();
  await expect(page.getByText("Non è uscito nessun foglio.")).toBeVisible();

  const pages = await sentPages(page);
  expect(pages).toHaveLength(1);
  expect(await page.evaluate(() => window.__e2e.canceled)).toEqual([pages[0].jobId]);
  await expectBackendHealthy(page);
});

test("la carta finisce durante la stampa: pausa a parole, poi riparte da sola", async ({ page }) => {
  await openPrint(page);
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(firstPageWaiting(page)).toBeVisible({ timeout: 10_000 });

  await setScenario(page, "carta-finita");
  await expect(page.getByRole("heading", { name: "Carica la carta" })).toBeVisible({ timeout: 3_000 });
  await expect(page.getByText("Carta finita").first()).toBeVisible();
  await expect(zoneWord(page)).toHaveText("Serve carta.");
  // La stampa è sospesa, non fallita: si può ancora annullare
  await expect(page.getByRole("button", { name: "Annulla stampa" })).toBeVisible();

  await setScenario(page, "pronta");
  await holdJobs(page, false);
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
  expect(await sentPages(page)).toHaveLength(3);
});

test("la stampante rifiuta il lavoro: errore a parole", async ({ page }) => {
  await openPrint(page, { scenario: "stampa-rifiutata" });
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
  await printButton(page).click();

  const result = page.getByRole("alert").filter({ hasText: "Non è uscito nessun foglio." });
  await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 10_000 });
  await expect(result).toContainText("non accetta queste opzioni");
  await expect(page.getByRole("button", { name: "Riprova" })).toBeVisible();
  expect(await sentPages(page)).toHaveLength(0);
});

test("la stampante smette di rispondere durante la stampa: lo dice, poi riprende", async ({ page }) => {
  await openPrint(page);
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(firstPageWaiting(page)).toBeVisible({ timeout: 10_000 });

  await setScenario(page, "non-risponde");
  await expect(zoneWord(page)).toHaveText("Non risponde.", { timeout: 5_000 });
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
  expect(await sentPages(page)).toHaveLength(0);
});

test("schermata Stampa: niente si sposta dalla scelta del file alla fine", async ({ page }) => {
  await openPrint(page);
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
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
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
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
  await openApp(page, { scenario: "in-stampa" });
  await page.getByText("Stampa un file").click();
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
  await expect(page.getByText(/La stampante sta finendo un altro lavoro: la tua stampa partirà dopo\./)).toBeVisible();
  await expect(printButton(page)).toBeEnabled();
});

test("pagina 2 di 3 rifiutata: Riprendi da pagina 2 manda solo la 2 e la 3", async ({ page }) => {
  await openPrint(page);
  await page.evaluate(() => {
    window.__e2e.faults.push({ send: 2, error: { kind: "rejected", message: "documento non valido" } });
  });
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
  await printButton(page).click();

  await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("È uscito 1 foglio su 3.")).toBeVisible();
  await expect(page.getByText("La pagina 2 non è partita: documento non valido")).toBeVisible();
  await expect(resultButton(page, "Torna alle opzioni")).toBeVisible();
  await resultButton(page, "Riprendi da pagina 2").click();

  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Sono usciti tutti i 3 fogli.")).toBeVisible();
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
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
  await printButton(page).click();

  await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/La stampante ha interrotto la pagina 2: errore interno della stampante/)).toBeVisible();
  expect(await sentPages(page)).toHaveLength(2);
  await resultButton(page, "Riprendi da pagina 2").click();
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
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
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
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
  await printButton(page).click();

  await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/^La pagina 2 potrebbe essere partita/)).toBeVisible();
  await expect(page.getByText(/non è partita/)).toHaveCount(0);
  await expect(resultButton(page, "Riprendi da pagina 2")).toBeVisible();
});

test("dopo una pagina senza risposta la scansione aspetta la stampante, e lo dice", async ({ page }) => {
  await openPrint(page);
  await page.evaluate(() => {
    window.__e2e.faults.push({
      send: 1,
      error: { kind: "unreachable", message: "la stampante non risponde (operation timed out)" },
    });
  });
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
  await printButton(page).click();
  await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 20_000 });

  // La pagina forse è nella stampante: appena cercata, la scansione non parte
  await goTo(page, "Scansione");
  await expect(scanButton(page)).toBeEnabled();
  await scanButton(page).click();
  await expect(statusLine(page)).toHaveText("La stampante sta stampando: la scansione può partire quando ha finito.");
  // Nessuno la segue più (FOLLOWED): forse sta finendo l'ultima pagina
  await page.evaluate(() => window.__e2e.ageActivity(10_000));
  await scanButton(page).click();
  await expect(statusLine(page)).toHaveText("La stampante sta ancora finendo l'ultima pagina: riprova tra poco.");
  // Passato il LEASE la scansione parte
  await page.evaluate(() => window.__e2e.ageActivity(30_000));
  await scanButton(page).click();
  await expect(statusLine(page)).toHaveText(/^Salvata nell'archivio: /, { timeout: 10_000 });
  expect(await page.evaluate(() => window.__e2e.scans.length)).toBe(1);
});

test("una scansione in corso ferma la stampa a parole, poi si riprova", async ({ page }) => {
  await openPrint(page);
  await page.evaluate(() => window.__e2e.holdScanner(true));
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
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

test("Torna alle opzioni riporta al modulo con lo stesso file", async ({ page }) => {
  await openPrint(page, { scenario: "stampa-rifiutata" });
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
  await printButton(page).click();
  await expect(page.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 10_000 });
  await resultButton(page, "Torna alle opzioni").click();
  await expect(page.getByRole("heading", { name: "Stampa", exact: true })).toBeVisible();
  await expect(page.getByText("relazione.pdf")).toBeVisible();
  await expect(printButton(page)).toBeEnabled();
});

test("carta finita segnalata come avviso leggero durante una pagina: pausa subito", async ({ page }) => {
  await openPrint(page);
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(firstPageWaiting(page)).toBeVisible({ timeout: 10_000 });

  await setScenario(page, "carta-finita-in-stampa");
  await expect(page.getByRole("heading", { name: "Carica la carta" })).toBeVisible({ timeout: 3_000 });
  await expect(page.getByText(/poi la stampa riparte/).first()).toBeVisible();

  await setScenario(page, "pronta");
  await holdJobs(page, false);
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
});

test("scegliere un file mentre il precedente si apre: vince l'ultimo", async ({ page }) => {
  await openPrint(page);
  const input = page.locator('input[type="file"]');
  await input.setInputFiles({ name: "lungo.pdf", mimeType: "application/pdf", buffer: makePdf(40) });
  await input.setInputFiles({ name: "breve.pdf", mimeType: "application/pdf", buffer: makePdf(2) });
  await expect(summaryText(page, "2 pagine · a colori · A4 · carta comune")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("lungo.pdf")).toHaveCount(0);
  // Il primo, finito dopo, non prende il posto del secondo
  await page.waitForTimeout(1_500);
  await expect(page.getByText("breve.pdf")).toBeVisible();
  await expect(summaryText(page, "2 pagine · a colori · A4 · carta comune")).toBeVisible();
});

test("durante una stampa non si scansiona: Scansiona spento, con il motivo", async ({ page }) => {
  await openPrint(page);
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(firstPageWaiting(page)).toBeVisible({ timeout: 10_000 });

  await goTo(page, "Scansione");
  await expect(scanButton(page)).toBeDisabled();
  await expect(scanButton(page)).toHaveAttribute("title", "Non durante una stampa");
  await expect(statusLine(page)).toHaveText("Non durante una stampa");

  // Finita la stampa si può scansionare, e il motivo se ne va senza spostare niente
  await restartLayoutWatch(page);
  await holdJobs(page, false);
  await expect(scanButton(page)).toBeEnabled({ timeout: 15_000 });
  await expect(statusLine(page)).toHaveText("Metti il foglio sul vetro a faccia in giù, contro l'angolo segnato.");
  await expect(scanButton(page)).not.toHaveAttribute("title");
  await expectNoLayoutShift(page);
  await expectBackendHealthy(page);
});

test("durante una stampa l'IP a mano resta al suo posto, spento, con il motivo", async ({ page }) => {
  await openPrint(page);
  await choose(page, "relazione.pdf", "application/pdf", pdf3);
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(firstPageWaiting(page)).toBeVisible({ timeout: 10_000 });

  await setScenario(page, "non-risponde");
  await goTo(page, "Stato");
  await expect(zoneWord(page)).toHaveText("Non risponde.", { timeout: 5_000 });
  const manual = page.locator("form").filter({ hasText: "Inserisci IP a mano" });
  await expect(manual).toContainText("Non durante una stampa");
  await expect(manual.getByLabel("Indirizzo IP o nome della stampante")).toBeDisabled();
  await expect(manual.getByRole("button", { name: "Collega" })).toBeDisabled();
  await expect(manual.getByRole("button", { name: "Collega" })).toHaveAttribute("title", "Non durante una stampa");
  expect(await page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "parse_printer_address").length)).toBe(0);

  await setScenario(page, "pronta");
  await holdJobs(page, false);
  await goTo(page, "Stampa");
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
});
