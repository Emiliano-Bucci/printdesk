// Screenshot di confronto della Scrivania.
import type { Locator, Page } from "@playwright/test";
import {
  copyTile,
  desk,
  editorTitle,
  expect,
  goTo,
  navItem,
  openApp,
  pill,
  pillDetail,
  pillWord,
  printTile,
  SCAN_NOW,
  type ScenarioName,
  scanTile,
  settle,
  sentPages,
  setScenario,
  sidebar,
  test,
  zoneWord,
} from "../fixtures";
import { printerStrip } from "../aiuti/stampanti";
import { printHeldAtSheet, printRejectedAtSheet } from "../aiuti/scrivania";
import { snap } from "./aiuti";

/** Le tavole della Scrivania disegnano i pulsanti delle fasce alti 38 px (la variante `roomy` di Band) */
const DESK_BUTTON_HEIGHT = 38;

/** Una fascia della Scrivania per titolo o etichetta: con role="alert" se si annuncia, altrimenti una regione */
const deskBand = (page: Page, name: string) =>
  desk(page).getByRole("alert", { name, exact: true }).or(desk(page).getByRole("region", { name, exact: true }));

/** I nomi dei lavori mandati, senza il nome del file e il riferimento della stampa */
const sentNames = async (page: Page) =>
  (await sentPages(page)).map((p) => p.jobName.replace(/^relazione\.pdf · | · #[0-9a-f]{4}$/g, ""));

/**
 * La fascia sta in cima alla Scrivania (niente sopra, a parte il margine; con `underStrip` c'è prima la stampante in uso),
 * sopra le tre azioni, e i recenti, se ci sono, sotto le azioni; i suoi
 * pulsanti sono quelli da 38 px delle tavole della Scrivania
 */
async function expectBandOnTop(page: Page, band: Locator, buttons: string[], { underStrip = false } = {}) {
  const bandBox = (await band.boundingBox())!;
  const deskTop = (await desk(page).boundingBox())!.y;
  let above = deskTop;
  if (underStrip) {
    const strip = (await printerStrip(page).boundingBox())!;
    expect(strip.y - deskTop).toBeLessThanOrEqual(40);
    above = strip.y + strip.height;
  }
  expect(bandBox.y).toBeGreaterThanOrEqual(above);
  expect(bandBox.y - above).toBeLessThanOrEqual(40);
  let tilesBottom = 0;
  for (const tile of [printTile(page), copyTile(page), scanTile(page)]) {
    await expect(tile).toBeVisible();
    const box = (await tile.boundingBox())!;
    expect(bandBox.y + bandBox.height).toBeLessThanOrEqual(box.y);
    tilesBottom = Math.max(tilesBottom, box.y + box.height);
  }
  const recents = desk(page).getByRole("region", { name: "Recenti" });
  if (await recents.count()) expect((await recents.boundingBox())!.y).toBeGreaterThanOrEqual(tilesBottom);
  for (const name of buttons) {
    const button = band.getByRole("button", { name, exact: true });
    await expect(button).toBeVisible();
    expect(Math.round((await button.boundingBox())!.height), `l'altezza di «${name}»`).toBe(DESK_BUTTON_HEIGHT);
  }
}

/** Le parole della pillola, per scenario (catalogo, sistema.md, «Le parole della pillola») */
const PILL_WORDS = [
  ["pronta", "Pronta"],
  ["in-stampa", "In stampa"],
  ["carta-finita", "Serve carta"],
  ["carta-inceppata", "Carta inceppata"],
  ["coperchio-aperto", "Sportello aperto"],
  ["inchiostro-basso", "Pronta"],
  ["risparmio-energetico", "A riposo"],
  ["non-risponde", "Non risponde"],
  ["stampa-bloccata", "Non stampa"],
  ["nuovo-indirizzo", "Non risponde"],
] as const;

/** La Scrivania ferma su un blocco: la parola nella pillola e la fascia */
async function openBlocked(page: Page, scenario: ScenarioName, word: string) {
  await page.clock.setFixedTime(SCAN_NOW);
  await openApp(page, { scenario });
  await expect(zoneWord(page)).toHaveText(word, { timeout: 10_000 });
  await expect(desk(page).getByRole("alert")).toBeVisible();
  await page.mouse.move(1110, 710);
  await settle(page);
}

test.describe("schermate", () => {
  test("scrivania: pronta, con i recenti", async ({ page }) => {
    await page.clock.setFixedTime(SCAN_NOW);
    await openApp(page, { scenario: "archivio" });
    await expect(zoneWord(page)).toHaveText("Pronta");
    const thumbs = page.getByRole("region", { name: "Recenti" }).locator("img");
    await expect(thumbs).toHaveCount(3);
    for (const img of await thumbs.all()) {
      await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
    }
    await snap(page, "scrivania-pronta");
  });

  // T8/AC1 (catalogo, scrivania.md, «Carta finita»): la carta finisce mentre
  // relazione.pdf (3 pagine) è al foglio 2. Sulla Scrivania la pillola «Serve
  // carta · relazione.pdf in pausa al foglio 2» e, in cima, sopra le tre
  // azioni, la fascia rossa «Carta finita» con il testo della tavola e «Ho
  // messo la carta». Le azioni restano usabili.
  test("scrivania: carta finita", async ({ page }) => {
    await openApp(page, { scenario: "pronta" });
    await expect(zoneWord(page)).toHaveText("Pronta");
    await printHeldAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
    await setScenario(page, "carta-finita");
    await goTo(page, "Scrivania");

    await expect(pillWord(page)).toHaveText("Serve carta", { timeout: 5_000 });
    await expect(pillDetail(page)).toHaveText("relazione.pdf in pausa al foglio 2");

    const band = desk(page).getByRole("alert", { name: "Carta finita" });
    await expect(band).toBeVisible();
    await expect(band).toContainText(
      "Metti fogli A4 nel vassoio: la stampa di relazione.pdf riparte da sola dal foglio 2.",
    );
    const done = band.getByRole("button", { name: "Ho messo la carta" });
    await expect(done).toBeEnabled();

    // In cima alla Scrivania, sopra le tre azioni, che restano usabili
    const bandBox = (await band.boundingBox())!;
    for (const tile of [printTile(page), copyTile(page), scanTile(page)]) {
      await expect(tile).toBeEnabled();
      expect(bandBox.y + bandBox.height).toBeLessThanOrEqual((await tile.boundingBox())!.y);
    }
    // Nient'altro sopra la fascia nella Scrivania
    const deskTop = (await desk(page).boundingBox())!.y;
    expect(bandBox.y - deskTop).toBeLessThanOrEqual(40);

    await page.mouse.move(1110, 710);
    await snap(page, "scrivania-carta-finita");
  });

  // T8/INV1 (catalogo, scrivania.md, «Non risponde»): la fascia «La stampante
  // non risponde» sulla Scrivania, con «Riprova ora» e «Cosa controllare», che
  // porta alla pagina Stampante
  test("scrivania: non risponde", async ({ page }) => {
    // L'ora dell'ultimo contatto sta nella pillola: con l'orologio fermo la sua larghezza non cambia
    await page.clock.setFixedTime(SCAN_NOW);
    await openApp(page, { scenario: "non-risponde", savedStatus: "pronta" });
    await expect(zoneWord(page)).toHaveText("Non risponde");
    await snap(page, "scrivania-non-risponde");

    const band = desk(page).getByRole("region", { name: "La stampante non risponde" });
    await expect(band).toBeVisible();
    await expect(band.getByRole("button", { name: "Riprova ora" })).toBeEnabled();
    // In cima, sopra le azioni, che restano visibili
    const bandBox = (await band.boundingBox())!;
    for (const tile of [printTile(page), copyTile(page), scanTile(page)]) {
      await expect(tile).toBeVisible();
      expect(bandBox.y + bandBox.height).toBeLessThanOrEqual((await tile.boundingBox())!.y);
    }
    await band.getByRole("button", { name: "Cosa controllare" }).click();
    await expect(navItem(page, "Stampanti")).toHaveAttribute("aria-current", "page");
  });

  // T9/AC1 (catalogo, scrivania.md, «Stampa da riprendere»): la stampante
  // rifiuta relazione.pdf (3 pagine) al foglio 2. Chiuso l'editor, in cima alla
  // Scrivania la fascia blu «relazione.pdf non è finita» con «È uscito 1 foglio
  // su 3, poi la stampante ha rifiutato il documento.», «Lascia stare» e
  // «Riprendi dal foglio 2», al posto della scheda di oggi («La stampa di … non
  // è finita» con «Torna alla stampa»). «Riprendi dal foglio 2» apre l'editor e
  // riparte da lì, senza altri clic.
  test("scrivania: stampa da riprendere", async ({ page }) => {
    await openApp(page, { scenario: "pronta" });
    await expect(zoneWord(page)).toHaveText("Pronta");
    await printRejectedAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });

    const band = deskBand(page, "relazione.pdf non è finita");
    await expect(band).toBeVisible();
    await expect(band).toContainText("È uscito 1 foglio su 3, poi la stampante ha rifiutato il documento.");
    await expectBandOnTop(page, band, ["Lascia stare", "Riprendi dal foglio 2"], { underStrip: true });
    // La scheda di oggi non c'è più
    await expect(page.getByRole("region", { name: "La stampa di relazione.pdf non è finita" })).toHaveCount(0);
    await expect(desk(page).getByRole("button", { name: /^Torna alla stampa/ })).toHaveCount(0);

    await band.getByRole("button", { name: "Riprendi dal foglio 2", exact: true }).click();
    await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
    expect(await sentNames(page)).toEqual(["pagina 1 di 3", "pagina 2 di 3", "pagina 3 di 3"]);
  });

  // T9/AC1: «Lascia stare» chiude la fascia della stampa da riprendere, e
  // tornando alla Scrivania da un'altra pagina non c'è più
  test("scrivania: stampa da riprendere, Lascia stare", async ({ page }) => {
    await openApp(page, { scenario: "pronta" });
    await expect(zoneWord(page)).toHaveText("Pronta");
    await printRejectedAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });

    const band = deskBand(page, "relazione.pdf non è finita");
    await expect(band).toBeVisible();
    await band.getByRole("button", { name: "Lascia stare", exact: true }).click();
    await expect(band).toHaveCount(0);
    // Il pulsante cliccato non c'è più: il focus passa a «Scegli un file», non si perde
    await expect(printTile(page)).toBeFocused();
    await goTo(page, "Documenti");
    await goTo(page, "Scrivania");
    await expect(printTile(page)).toBeVisible();
    await expect(band).toHaveCount(0);
    expect(await sentNames(page)).toEqual(["pagina 1 di 3"]);
  });

  // T9/AC2 (catalogo, scrivania.md, «Inchiostro in esaurimento» e «Nuovo
  // indirizzo»): la fascia ambra «Colore quasi finito» e quella blu del nuovo
  // indirizzo stanno in cima alla Scrivania, sopra le tre azioni, con i recenti
  // sotto; i loro pulsanti sono quelli da 38 px delle tavole della Scrivania
  test("scrivania: avvisi in cima", async ({ page }) => {
    await openApp(page, { scenario: "inchiostro-basso-documenti" });
    await expect(zoneWord(page)).toHaveText("Pronta");
    const ink = deskBand(page, "Colore quasi finito");
    await expect(ink).toBeVisible({ timeout: 10_000 });
    await expect(ink).toContainText("Restano circa 20 pagine a colori.");
    await expect(desk(page).getByRole("region", { name: "Recenti" })).toBeVisible();
    await expectBandOnTop(page, ink, []);

    await openApp(page, { scenario: "nuovo-indirizzo-documenti", savedStatus: "pronta" });
    await expect(zoneWord(page)).toHaveText("Non risponde");
    const moved = deskBand(page, "Nuovo indirizzo");
    await expect(moved).toBeVisible({ timeout: 10_000 });
    await expect(moved).toContainText("La stampante ha un indirizzo nuovo");
    await expect(moved).toContainText("192.168.1.57");
    await expect(desk(page).getByRole("region", { name: "Recenti" })).toBeVisible();
    await expectBandOnTop(page, moved, ["No, lascia stare", "Usa il nuovo indirizzo"]);
  });

  test("scrivania: stampa bloccata", async ({ page }) => {
    await openApp(page, { scenario: "stampa-bloccata", savedStatus: "pronta" });
    await expect(zoneWord(page)).toHaveText("Non stampa");
    await snap(page, "scrivania-stampa-bloccata");
  });

  // Da T6 la barra stretta non c'è più: con `/?barra-stretta` la Scrivania è
  // quella normale, con la barra laterale intera e «Serve carta» nella
  // pillola (catalogo, sistema.md, «Barra stretta con carta finita»)
  test("barra stretta: serve carta", async ({ page }) => {
    await openApp(page, { scenario: "carta-finita", path: "/?barra-stretta" });
    await expect(zoneWord(page)).toHaveText("Serve carta");
    expect((await sidebar(page).boundingBox())!.width).toBe(220);
    await snap(page, "barra-stretta-serve-carta");
  });

  test("scrivania: carta inceppata", async ({ page }) => {
    await openBlocked(page, "carta-inceppata", "Carta inceppata");
    await snap(page, "scrivania-carta-inceppata");
  });

  test("scrivania: sportello aperto", async ({ page }) => {
    await openBlocked(page, "coperchio-aperto", "Sportello aperto");
    await snap(page, "scrivania-sportello-aperto");
  });

  test("scrivania: cartuccia mancante", async ({ page }) => {
    await openBlocked(page, "cartuccia-mancante", "Manca una cartuccia");
    await snap(page, "scrivania-cartuccia-mancante");
  });

  test("scrivania: cartuccia vuota", async ({ page }) => {
    await openBlocked(page, "cartuccia-vuota", "Colore finito");
    await snap(page, "scrivania-cartuccia-vuota");
  });

  // Le parole di stato, un test per scenario: uno screenshot della pillola per parola
  for (const [scenario, word] of PILL_WORDS) {
    test(`pillola: le parole, ${scenario}`, async ({ page }) => {
      await page.clock.setFixedTime(SCAN_NOW);
      const lost = scenario === "non-risponde" || scenario === "stampa-bloccata" || scenario === "nuovo-indirizzo";
      await openApp(page, { scenario, savedStatus: lost ? "pronta" : true });
      await expect(pillWord(page)).toHaveText(word, { timeout: 10_000 });
      // Il nuovo indirizzo si sa solo dopo la ricerca in rete
      if (scenario === "nuovo-indirizzo") await expect(pillDetail(page)).toHaveText("all'indirizzo vecchio", { timeout: 10_000 });
      await page.mouse.move(1110, 710);
      await settle(page);
      await expect(pill(page)).toHaveScreenshot(`pillola-${scenario}.png`);
    });
  }
});
