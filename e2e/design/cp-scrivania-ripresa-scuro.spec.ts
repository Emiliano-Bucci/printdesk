// T27/AC4: come cp-scrivania-ripresa.spec.ts, con il Mac in modo scuro, contro la tavola
// cp/scrivania-ripresa-scuro (design/proposte-ux/cp/scrivania-ripresa-scuro.html, .win 1120 × 720).
// Riferimento: cp-scrivania-ripresa-scuro.png qui accanto (e2e/aiuti/design.ts).
import { PRINTS_NOW } from "../../src/e2e/scenarios";
import { desk, expect, openApp, pillWord, settle, test } from "../fixtures";
import { printRejectedAtSheet } from "../aiuti/scrivania";
import { boardParts, DESK_ACTIONS, drawWindowButtons, expectAroundActions, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-ripresa-scuro";
/** Regione del catalogo, scrivania.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 498 };

test.use({ colorScheme: "dark" });

test("cp/scrivania-ripresa-scuro: al buio, stampa da riprendere", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, DESK_ACTIONS);

  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario: "documenti-stampe-24" });
  await expect(pillWord(page)).toHaveText("Pronta");
  await printRejectedAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
  await expect(pillWord(page)).toHaveText("Pronta");
  await expect(desk(page).getByRole("button", { name: "Riprendi dal foglio 2", exact: true })).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectAroundActions(page, browser, board, REGION, "cp-scrivania-ripresa-scuro-regione");
});
