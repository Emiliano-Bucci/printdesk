// T20/AC7: la pagina Stampante con i dettagli tecnici aperti, contro la tavola
// cp/stampante-dettagli (design/proposte-ux/cp/stampante-dettagli.html, .win
// 1120 × 720). Riferimento: cp-stampante-dettagli.png qui accanto
// (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/stampante.md, «Dettagli
// tecnici aperti») è tutta la finestra, 0,0,1120,720: si confronta intera,
// con la tolleranza dell'AC (0,5%) e la soglia di design.threshold.
//
// L'app nello stato della tavola: lo scenario "stampante-colore-basso"
// (src/e2e/scenarios/cp-stampante.ts: nero all'80%, colore al 12%, firmware
// FIRMWARE0001 e 1.284 pagine di DETAILS, i 24 documenti di ARCHIVE_24), la
// pagina Stampante dalla barra laterale, clic sulla riga «Dettagli tecnici»,
// il mouse lontano. I semafori della finestra si aggiungono dove li mette la
// tavola.
import { expect, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";
import { openPrinterPage, printerList, printerTitle, technicalRow } from "../aiuti/stampante";

const BOARD = "cp/stampante-dettagli";
/** Regione del catalogo, stampante.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 720 };

test("cp/stampante-dettagli: la pagina Stampante con i dettagli tecnici aperti", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await openPrinterPage(page, "stampante-colore-basso");
  await expect(printerTitle(page, "Pronta")).toBeVisible();
  await technicalRow(page).click();
  await expect(technicalRow(page)).toHaveAttribute("aria-expanded", "true");
  await expect(printerList(page, "Collegamento").getByText("Stato IPP", { exact: true })).toBeVisible();
  await expect(printerList(page, "Dalle altre app").getByRole("button", { name: /^Aggiungi\b/ })).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-stampante-dettagli-finestra");
});
