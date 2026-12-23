// T26/AC2: come cp-scrivania-primouso.spec.ts, con il Mac in modo scuro, contro la tavola
// cp/scrivania-primouso-scuro (design/proposte-ux/cp/scrivania-primouso-scuro.html, .win 1120 × 720).
// Riferimento: cp-scrivania-primouso-scuro.png qui accanto (e2e/aiuti/design.ts).
import { desk, expect, openApp, settle, test, zoneWord } from "../fixtures";
import { boardParts, DESK_ACTIONS, drawWindowButtons, expectAroundActions, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-primouso-scuro";
/** Regione del catalogo, scrivania.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 376 };

test.use({ colorScheme: "dark" });

test("cp/scrivania-primouso-scuro: al buio, al primo uso, senza recenti", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, DESK_ACTIONS);

  await openApp(page, { scenario: "pronta" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  await expect(desk(page)).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectAroundActions(page, browser, board, REGION, "cp-scrivania-primouso-scuro-regione");
});
