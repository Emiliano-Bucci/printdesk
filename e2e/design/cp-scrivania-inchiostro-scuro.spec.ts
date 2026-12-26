// T27/AC3: come cp-scrivania-inchiostro.spec.ts, con il Mac in modo scuro, contro la tavola
// cp/scrivania-inchiostro-scuro (design/proposte-ux/cp/scrivania-inchiostro-scuro.html, .win 1120 × 720).
// Riferimento: cp-scrivania-inchiostro-scuro.png qui accanto (e2e/aiuti/design.ts).
import { PRINTS_NOW } from "../../src/e2e/scenarios";
import { desk, expect, openApp, pillWord, settle, test } from "../fixtures";
import { boardParts, DESK_ACTIONS, drawWindowButtons, expectAroundActions, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-inchiostro-scuro";
/** Regione del catalogo, scrivania.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 498 };

test.use({ colorScheme: "dark" });

test("cp/scrivania-inchiostro-scuro: al buio, colore al 12%", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, DESK_ACTIONS);

  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario: "inchiostro-basso-documenti" });
  await expect(pillWord(page)).toHaveText("Pronta");
  await expect(desk(page).getByRole("region", { name: "Colore quasi finito" })).toBeVisible({ timeout: 10_000 });
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectAroundActions(page, browser, board, REGION, "cp-scrivania-inchiostro-scuro-regione");
});
