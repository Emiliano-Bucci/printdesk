// Screenshot di confronto delle schermate principali, più la prova che la
// misura degli spostamenti funzioni davvero in tutti e due i motori.
//
// Aggiornare i riferimenti dopo un cambio voluto: pnpm test:e2e:update
import type { Page } from "@playwright/test";
import {
  docCard,
  docPanel,
  editorTitle,
  expect,
  expectNoLayoutShift,
  goTo,
  holdJobs,
  openApp,
  openPrint,
  openSection,
  choosePages,
  openMoreOptions,
  optionSwitch,
  printButton,
  restartLayoutWatch,
  SCAN_NOW,
  scanButton,
  scanPanel,
  setScenario,
  settle,
  sheetsBox,
  sidebar,
  statusLine,
  test,
  zone,
  zoneWord,
  type ScenarioName,
} from "./fixtures";

/** Ora e tempi relativi cambiano a ogni giro: si coprono */
// Solo il testo visibile (non quello nei dettagli chiusi) e non l'etichetta fissa "Ultimo contatto"
const moving = (page: Page) =>
  [page.getByText(/^Aggiornato alle/), page.getByText(/^Ultimo contatto /)].map((l) => l.filter({ visible: true }));

const snap = (page: Page, name: string) => expect(page).toHaveScreenshot(`${name}.png`, { mask: moving(page) });

/** Le immagini dell'editor (miniature, più l'anteprima se c'è) tutte disegnate: pdf.js arriva dopo il conteggio */
async function pagesDrawn(page: Page, images: number) {
  const drawn = () =>
    page
      .getByRole("main")
      .locator("img")
      .evaluateAll((els) => els.map((e) => (e as HTMLImageElement).complete && (e as HTMLImageElement).naturalWidth > 0));
  await expect.poll(drawn, { timeout: 10_000 }).toEqual(Array(images).fill(true));
}

/** L'errore di expectNoLayoutShift, o null se la misura non ha visto niente */
const layoutError = (page: Page) => expectNoLayoutShift(page).then(
  () => null,
  (e: Error) => e.message,
);

test.describe("la misura degli spostamenti", () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await expect(zoneWord(page)).toHaveText("Pronta.");
    await restartLayoutWatch(page);
  });

  test("vede un banner che spinge giù la pagina", async ({ page, browserName }) => {
    // Compare in cima alla schermata, senza nessun clic
    await page.evaluate(() => {
      const banner = document.createElement("div");
      banner.style.height = "40px";
      document.querySelector("main")?.prepend(banner);
    });
    const error = await layoutError(page);
    expect(error).toMatch(/elementi che si sono spostati/);
    expect(error, "nomina quello che è sotto il banner").toMatch(/Stampa un file/);
    if (browserName === "chromium") {
      const cls = await page.evaluate(() => (window.__layout.flush(), window.__layout.cls));
      expect(cls, "anche il CLS del browser").toBeGreaterThan(0);
    }
  });

  test("vede un pezzo rimontato in un altro posto", async ({ page }) => {
    // Lo stesso pulsante tolto e rimesso 30 px più in basso: è un elemento nuovo
    await page.evaluate(() => {
      const button = [...document.querySelectorAll("main button")].find((b) => b.textContent?.includes("Stampa un file"));
      if (!button?.parentElement) throw new Error("manca il pulsante");
      const copy = button.cloneNode(true) as HTMLElement;
      copy.style.marginTop = "30px";
      button.replaceWith(copy);
    });
    expect(await layoutError(page)).toMatch(/Stampa un file.*\(rimontato\)/);
  });

  test("vede il blocco di stato che cambia misura", async ({ page }) => {
    await page.evaluate(() => {
      const zone = document.querySelector<HTMLElement>('section[aria-label="Stato della stampante"]');
      if (zone) zone.style.height = `${zone.offsetHeight - 20}px`;
    });
    expect(await layoutError(page)).toMatch(/il blocco di stato ha cambiato misura/);
  });

  test("non vede niente se niente si muove", async ({ page }) => {
    expect(await layoutError(page)).toBeNull();
  });
});

test.describe("schermate", () => {
  test("ricerca", async ({ page }) => {
    await openApp(page, { savedPrinter: false });
    await expect(page.getByText("Ricerca finita.")).toBeVisible();
    await snap(page, "ricerca");
  });

  test("scrivania: pronta, con i recenti", async ({ page }) => {
    await page.clock.setFixedTime(SCAN_NOW);
    await openApp(page, { scenario: "archivio" });
    await expect(zoneWord(page)).toHaveText("Pronta.");
    const thumbs = page.getByRole("region", { name: "Recenti" }).locator("img");
    await expect(thumbs).toHaveCount(3);
    for (const img of await thumbs.all()) {
      await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
    }
    await snap(page, "scrivania-pronta");
  });

  test("scrivania: carta finita", async ({ page }) => {
    await openApp(page, { scenario: "carta-finita" });
    await expect(zoneWord(page)).toHaveText("Serve carta.");
    await snap(page, "scrivania-carta-finita");
  });

  test("scrivania: non risponde", async ({ page }) => {
    await openApp(page, { scenario: "non-risponde", savedStatus: "pronta" });
    await expect(zoneWord(page)).toHaveText("Non risponde.");
    await snap(page, "scrivania-non-risponde");
  });

  test("scrivania: stampa bloccata", async ({ page }) => {
    await openApp(page, { scenario: "stampa-bloccata", savedStatus: "pronta" });
    await expect(zoneWord(page)).toHaveText("Non stampa.");
    await snap(page, "scrivania-stampa-bloccata");
  });

  test("fotocopia", async ({ page }) => {
    await openApp(page);
    await expect(zoneWord(page)).toHaveText("Pronta.");
    await page.getByRole("main").getByRole("button", { name: /^Fotocopia/ }).click();
    const sheet = page.getByRole("dialog", { name: "Fotocopia" });
    // I valori di partenza: vetro, 1 copia, bianco e nero, l'interruttore spento
    await expect(sheet.getByRole("button", { name: "Fai 1 copia" })).toBeVisible();
    await expect(sheet.getByRole("switch", { name: "Fammela vedere prima" })).not.toBeChecked();
    await page.mouse.move(0, 0);
    await settle(page);
    await snap(page, "fotocopia");
  });

  test("stampante", async ({ page }) => {
    await openApp(page);
    await expect(zoneWord(page)).toHaveText("Pronta.");
    await goTo(page, "Stampante");
    await expect(page.getByRole("main")).toContainText("1.284 in tutto");
    await snap(page, "stampante");
  });

  test("stampante: pulizia in corso", async ({ page }) => {
    await openApp(page, { scenario: "pulizia-in-corso" });
    await expect(zoneWord(page)).toHaveText("Pronta.");
    await goTo(page, "Stampante");
    const maintenance = page.getByRole("region", { name: "Manutenzione" });
    await maintenance.getByRole("button", { name: /^Pulisci le testine/ }).click();
    await expect(maintenance.getByRole("group", { name: /^Conferma/ })).toBeVisible();
    await snap(page, "stampante-pulizia-conferma");
    await maintenance.getByRole("group", { name: /^Conferma/ }).getByRole("button", { name: "Pulisci le testine" }).click();
    await expect(maintenance.getByRole("status")).toContainText("Sta pulendo le testine");
    await snap(page, "stampante-pulizia");
  });

  test("barra: risparmio energetico", async ({ page }) => {
    await openApp(page, { scenario: "risparmio-energetico" });
    await expect(zoneWord(page)).toHaveText("Pronta.");
    await expect(zone(page).getByText("Risparmio energetico")).toBeVisible();
    await expect(sidebar(page)).toHaveScreenshot("barra-risparmio-energetico.png");
  });

  test("barra stretta: serve carta", async ({ page }) => {
    await openApp(page, { scenario: "carta-finita", path: "/?barra-stretta" });
    await expect(zoneWord(page)).toHaveText("Serve carta.");
    await snap(page, "barra-stretta-serve-carta");
  });

  test("editor: pronto e altre opzioni", async ({ page }) => {
    await openPrint(page);
    await expect(sheetsBox(page)).toHaveText("3 pagine, solo fronte, a colori: 3 fogli A4.");
    await pagesDrawn(page, 4);
    await snap(page, "editor-pronto");

    await openMoreOptions(page);
    await optionSwitch(page, "Fronte e retro").click();
    await choosePages(page, "1-3");
    await expect(sheetsBox(page)).toHaveText("3 pagine, fronte e retro, a colori: 2 fogli A4.");
    await snap(page, "editor-altre-opzioni");
  });

  test("editor: in corso e finita", async ({ page }) => {
    await openPrint(page);
    await pagesDrawn(page, 4);
    await holdJobs(page, true);
    await printButton(page).click();
    await expect(page.getByText(/^0 di 3 fogli stampati · pagina 1/)).toBeVisible({ timeout: 10_000 });
    await pagesDrawn(page, 4);
    await snap(page, "editor-in-corso");

    await holdJobs(page, false);
    await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
    await pagesDrawn(page, 4);
    await snap(page, "editor-finita");
  });

  test("editor: serve carta durante la stampa", async ({ page }) => {
    await openPrint(page);
    await holdJobs(page, true);
    await printButton(page).click();
    await expect(page.getByText(/^0 di 3 fogli stampati · pagina 1/)).toBeVisible({ timeout: 10_000 });
    await setScenario(page, "carta-finita-in-stampa");
    await expect(page.getByRole("heading", { name: "Carica la carta" })).toBeVisible({ timeout: 3_000 });
    await pagesDrawn(page, 4);
    await snap(page, "editor-serve-carta");
  });

  test("editor: gira i fogli e foglio di prova", async ({ page }) => {
    await openPrint(page);
    await openMoreOptions(page);
    await optionSwitch(page, "Fronte e retro").click();
    await printButton(page).click();
    await expect(page.getByRole("heading", { name: "Gira i fogli", exact: true })).toBeVisible({ timeout: 15_000 });
    await pagesDrawn(page, 3);
    await snap(page, "editor-gira-fogli");

    await page.getByRole("button", { name: "Non stampare i retro" }).click();
    await expect(page.getByRole("heading", { name: "Stampa annullata" })).toBeVisible();
    await page.getByRole("button", { name: "Torna alle opzioni" }).click();
    await openMoreOptions(page);
    await page.getByRole("button", { name: "Stampa il foglio di prova" }).click();
    await expect(page.getByRole("heading", { name: "Gira i fogli", exact: true })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Ho rimesso i fogli, stampa i retro" }).click();
    await expect(page.getByRole("heading", { name: "Foglio di prova", exact: true })).toBeVisible({ timeout: 15_000 });
    await snap(page, "editor-foglio-di-prova");
  });
});

// Scansione e Documenti all'ora fissa delle prove (openSection): nomi e date
// delle scansioni non cambiano da un giro all'altro.
test.describe("schermate di scansione e documenti", () => {
  /** Le immagini dell'editor tutte disegnate (le pagine temporanee arrivano come JPEG) */
  const imagesDrawn = (page: Page) =>
    page
      .getByRole("main")
      .locator("img")
      .evaluateAll((els) => els.every((e) => (e as HTMLImageElement).complete && (e as HTMLImageElement).naturalWidth > 0));
  const feeder = (page: Page) =>
    scanPanel(page).getByRole("group", { name: "Da dove" }).getByRole("button", { name: "Alimentatore" }).click();
  /** Le righe sotto le miniature della colonna: "1", "2", "1 · in corso" */
  const pageLabels = (page: Page) => page.getByRole("region", { name: "Pagine" }).getByText(/^\d+( · in corso)?$/);
  const anotherButton = (page: Page) => scanPanel(page).getByRole("button", { name: "Un'altra pagina", exact: true });

  /** L'editor in modalità scansione dal riquadro Scansiona (T6), scanner trovato */
  async function openScanMode(page: Page, scenario?: ScenarioName) {
    await openSection(page, "Scansione", { scenario });
    await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
    await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
  }

  test("scansione: pronta, in corso e con la prima pagina", async ({ page }) => {
    await openScanMode(page);
    await page.mouse.move(0, 0);
    await snap(page, "scansione-pronta");

    await holdJobs(page, true);
    await scanButton(page).click();
    await expect(pageLabels(page)).toHaveText(["1 · in corso"]);
    await page.mouse.move(0, 0);
    await snap(page, "scansione-in-corso");

    // Arrivata, la pagina è nella colonna e nell'anteprima; il ritaglio non si apre da solo
    await holdJobs(page, false);
    await expect(pageLabels(page)).toHaveText(["1"], { timeout: 10_000 });
    await expect(anotherButton(page)).toBeEnabled({ timeout: 10_000 });
    await expect.poll(() => imagesDrawn(page), { timeout: 10_000 }).toBe(true);
    await page.mouse.move(0, 0);
    await snap(page, "scansione-salvata");
  });

  test("scansione: più pagine dal vetro", async ({ page }) => {
    await openScanMode(page);
    await scanButton(page).click();
    await expect(pageLabels(page)).toHaveText(["1"], { timeout: 10_000 });
    for (const n of [2, 3]) {
      await expect(anotherButton(page)).toBeEnabled({ timeout: 10_000 });
      await anotherButton(page).click();
      await expect(pageLabels(page)).toHaveText(Array.from({ length: n }, (_, i) => String(i + 1)), { timeout: 10_000 });
    }
    await expect(anotherButton(page)).toBeEnabled({ timeout: 10_000 });
    await expect.poll(() => imagesDrawn(page), { timeout: 10_000 }).toBe(true);
    await page.mouse.move(0, 0);
    await snap(page, "scansione-piu-pagine");
  });

  test("scansione: incompleta", async ({ page }) => {
    await openScanMode(page, "alimentatore-inceppato");
    await feeder(page);
    await scanButton(page).click();
    // Le 2 pagine arrivate nella colonna, e l'avviso nel pannello
    await expect(pageLabels(page)).toHaveText(["1", "2"], { timeout: 10_000 });
    await expect(statusLine(page)).toHaveText(/^Scansione incompleta: un foglio si è inceppato nell'alimentatore/, { timeout: 10_000 });
    await expect.poll(() => imagesDrawn(page), { timeout: 10_000 }).toBe(true);
    await page.mouse.move(0, 0);
    await snap(page, "scansione-incompleta");
  });

  test("scansione: alimentatore vuoto", async ({ page }) => {
    await openScanMode(page, "alimentatore-vuoto");
    await feeder(page);
    await scanButton(page).click();
    await expect(statusLine(page)).toHaveText(/^Non ci sono fogli nell'alimentatore/, { timeout: 10_000 });
    await expect(scanButton(page)).toBeEnabled();
    await page.mouse.move(0, 0);
    await snap(page, "alimentatore-vuoto");
  });

  /** Le 24 schede dello scenario "documenti", con tutte le miniature disegnate */
  async function openDocuments(page: Page) {
    await openSection(page, "Documenti", { scenario: "documenti" });
    const imgs = page.getByRole("main").locator("img");
    await expect(imgs).toHaveCount(24);
    await expect.poll(() => imgs.evaluateAll((all: HTMLImageElement[]) => all.every((img) => img.complete && img.naturalWidth > 0))).toBe(true);
  }

  test("documenti", async ({ page }) => {
    await openDocuments(page);
    await snap(page, "documenti");
  });

  test("documenti con una scansione scelta", async ({ page }) => {
    await openDocuments(page);
    await docCard(page, "Bolletta luce").click();
    await expect(docPanel(page).locator("img")).toHaveCount(1);
    await expect.poll(() => docPanel(page).locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
    await page.mouse.move(0, 0);
    await snap(page, "documenti-selezione");
  });

  test("documenti vuoti", async ({ page }) => {
    await openSection(page, "Documenti");
    await expect(page.getByText("Ancora nessun documento.")).toBeVisible();
    await snap(page, "documenti-vuoti");
  });
});
