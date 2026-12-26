// T7/AC6: la Scrivania al primo uso, senza documenti, contro la tavola
// cp/scrivania-primouso (design/proposte-ux/cp/scrivania-primouso.html,
// .win 1120 × 720). Riferimento: cp-scrivania-primouso.png qui accanto
// (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/scrivania.md, «Al primo uso,
// senza recenti») è 0,0,1120,410: barra laterale, barra del titolo con la
// pillola, le tre azioni e l'intestazione «Recenti» senza «Tutti i
// documenti». Si confronta intera, con la tolleranza dell'AC.
//
// L'app nello stato della tavola: lo scenario "pronta", che non ha archivio;
// Scrivania, «Pronta», il mouse lontano. I semafori della finestra li disegna
// macOS, non il browser: si aggiungono dove li mette la tavola.
import { desk, expect, openApp, settle, test, zoneWord } from "../fixtures";
import { boardParts, DESK_ACTIONS, drawWindowButtons, expectAroundActions, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-primouso";
/** Regione del catalogo, scrivania.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 410 };

test("cp/scrivania-primouso: al primo uso, senza recenti", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, DESK_ACTIONS);

  await openApp(page, { scenario: "pronta" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  await expect(desk(page)).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectAroundActions(page, browser, board, REGION, "cp-scrivania-primouso-regione");
});
