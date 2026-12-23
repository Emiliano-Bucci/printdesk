// T7/AC5: la Scrivania con la stampante pronta e i recenti, contro la tavola
// cp/scrivania (design/proposte-ux/cp/scrivania.html, .win 1120 × 720).
// Riferimento: cp-scrivania.png qui accanto (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/scrivania.md, «Con i
// recenti») è 0,0,1120,376: barra laterale, barra del titolo con la pillola,
// le tre azioni e l'intestazione «Recenti» con «Tutti i documenti». Lascia
// fuori le miniature dei recenti, che l'app rende dai file. Si confronta
// intera, con la tolleranza dell'AC.
//
// L'app nello stato della tavola: lo scenario "documenti-stampe" all'ora
// PRINTS_NOW, Scrivania, «Pronta», le miniature dei recenti disegnate, il
// mouse lontano. I semafori della finestra li disegna macOS, non il browser:
// si aggiungono dove li mette la tavola.
import { PRINTS_NOW } from "../../src/e2e/scenarios";
import { desk, expect, openApp, settle, test, zoneWord } from "../fixtures";
import { boardParts, DESK_ACTIONS, drawWindowButtons, expectAroundActions, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania";
/** Regione del catalogo, scrivania.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 376 };

test("cp/scrivania: pronta, con i recenti", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, DESK_ACTIONS);

  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario: "documenti-stampe" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  const recents = desk(page).getByRole("region", { name: "Recenti" });
  await expect(recents.getByRole("listitem").first()).toBeVisible();
  for (const img of await recents.locator("img").all()) {
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
  }
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectAroundActions(page, browser, board, REGION, "cp-scrivania-regione");
});
