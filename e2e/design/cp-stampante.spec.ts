// T20/AC6: la pagina Stampante con la stampante pronta e il colore al 12%,
// contro la tavola cp/stampante (design/proposte-ux/cp/stampante.html, .win
// 1120 × 720). Riferimento: cp-stampante.png qui accanto (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/stampante.md, «Pronta») è
// tutta la finestra, 0,0,1120,720: si confronta intera, con la tolleranza
// dell'AC (0,5%) e la soglia di design.threshold.
//
// L'app nello stato della tavola: lo scenario "stampante-colore-basso"
// (src/e2e/scenarios/cp-stampante.ts: nero all'80%, colore al 12%, i dettagli
// di DETAILS e i 24 documenti di ARCHIVE_24, «Documenti 24» nella barra
// laterale), la pagina Stampante dalla barra laterale, il servizio del menu
// PDF da aggiungere (come il finto backend di partenza), il mouse lontano. I
// semafori della finestra li disegna macOS, non il browser: si aggiungono
// dove li mette la tavola.
import { expect, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";
import { cartridge, openPrinterPage, printerList, printerTitle } from "../aiuti/stampante";

const BOARD = "cp/stampante";
/** Regione del catalogo, stampante.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 720 };

test("cp/stampante: la pagina Stampante pronta con il colore al 12%", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await openPrinterPage(page, "stampante-colore-basso");
  await expect(printerTitle(page, "Pronta")).toBeVisible();
  await expect(cartridge(page, "Colore", 12)).toBeVisible();
  await expect(printerList(page, "Dalle altre app").getByRole("button", { name: /^Aggiungi\b/ })).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-stampante-finestra");
});
