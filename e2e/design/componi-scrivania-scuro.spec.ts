// T13: componi/scrivania-scuro (design/proposte-ux/componi/scrivania-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-scrivania-scuro.png qui accanto (e2e/aiuti/design.ts). La regione è quella del catalogo della
// Scrivania, fino all'intestazione dei Recenti: le schede sotto sono di recenti/b (recenti-b.spec.ts).
import { PRINTS_NOW } from "../../src/e2e/scenarios";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";
import { composeTile } from "../aiuti/componi";
import { expect, openApp, settle, test, zoneWord } from "../fixtures";

test.use({ colorScheme: "dark" });

test("componi/scrivania-scuro: le tre azioni accanto alla zona di rilascio", async ({ page, browser }) => {
  const board = await boardParts(browser, "componi/scrivania-scuro", {});
  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario: "documenti-stampe" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  await expect(composeTile(page)).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);
  await expectPartMatches(page, browser, board.png, { x: 0, y: 0, width: 1120, height: 374 }, "componi-scrivania-scuro-regione");
});
