// T27/AC5: come cp-scrivania-nuovoindirizzo.spec.ts, con il Mac in modo scuro, contro la tavola
// cp/scrivania-nuovoindirizzo-scuro (design/proposte-ux/cp/scrivania-nuovoindirizzo-scuro.html, .win 1120 × 720).
// Riferimento: cp-scrivania-nuovoindirizzo-scuro.png qui accanto (e2e/aiuti/design.ts).
import { PRINTS_NOW } from "../../src/e2e/scenarios";
import { desk, expect, openApp, pillWord, settle, test } from "../fixtures";
import { boardParts, DESK_ACTIONS, drawWindowButtons, expectAroundActions, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-nuovoindirizzo-scuro";
/** Regione del catalogo, scrivania.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 446 };

test.use({ colorScheme: "dark" });

test("cp/scrivania-nuovoindirizzo-scuro: al buio, la stampante ha un indirizzo nuovo", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, DESK_ACTIONS);

  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario: "nuovo-indirizzo-documenti", savedStatus: "pronta" });
  await expect(pillWord(page)).toHaveText("Non risponde");
  await expect(desk(page).getByRole("button", { name: "Usa il nuovo indirizzo", exact: true })).toBeVisible({
    timeout: 10_000,
  });
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectAroundActions(page, browser, board, REGION, "cp-scrivania-nuovoindirizzo-scuro-regione");
});
