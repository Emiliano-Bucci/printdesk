// T20/AC8: la pagina Stampante con la stampante a riposo, contro la tavola
// cp/stampante-riposo (design/proposte-ux/cp/stampante-riposo.html, .win
// 1120 × 720). Riferimento: cp-stampante-riposo.png qui accanto
// (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/stampante.md, «A riposo») è
// tutta la finestra, 0,0,1120,720: si confronta intera, con la tolleranza
// dell'AC (0,5%) e la soglia di design.threshold.
//
// L'app nello stato della tavola: lo scenario "stampante-a-riposo"
// (src/e2e/scenarios/cp-stampante.ts: come "stampante-colore-basso", con
// `powerSave: true`), la pagina Stampante dalla barra laterale, il mouse
// lontano. I semafori della finestra si aggiungono dove li mette la tavola.
import { expect, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";
import { cartridge, openPrinterPage, printerList, printerTitle } from "../aiuti/stampante";

const BOARD = "cp/stampante-riposo";
/** Regione del catalogo, stampante.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 720 };

test("cp/stampante-riposo: la pagina Stampante con la stampante a riposo", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await openPrinterPage(page, "stampante-a-riposo");
  await expect(printerTitle(page, "A riposo")).toBeVisible();
  await expect(cartridge(page, "Colore", 12)).toBeVisible();
  await expect(printerList(page, "Dalle altre app").getByRole("button", { name: /^Aggiungi\b/ })).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-stampante-riposo-finestra");
});
