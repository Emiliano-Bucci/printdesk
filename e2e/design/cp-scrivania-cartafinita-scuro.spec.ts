// T27/AC1: come cp-scrivania-cartafinita.spec.ts, con il Mac in modo scuro, contro la tavola
// cp/scrivania-cartafinita-scuro (design/proposte-ux/cp/scrivania-cartafinita-scuro.html, .win 1120 × 720).
// Riferimento: cp-scrivania-cartafinita-scuro.png qui accanto (e2e/aiuti/design.ts).
import { PRINTS_NOW } from "../../src/e2e/scenarios";
import { desk, expect, goTo, openApp, pillWord, setScenario, settle, test } from "../fixtures";
import { printHeldAtSheet } from "../aiuti/scrivania";
import { boardParts, DESK_ACTIONS, drawWindowButtons, expectAroundActions, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-cartafinita-scuro";
/** Regione del catalogo, scrivania.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 498 };

test.use({ colorScheme: "dark" });

test("cp/scrivania-cartafinita-scuro: al buio, carta finita durante una stampa", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, DESK_ACTIONS);

  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario: "documenti-stampe-24" });
  await expect(pillWord(page)).toHaveText("Pronta");
  await printHeldAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
  await setScenario(page, "carta-finita");
  await goTo(page, "Scrivania");
  await expect(pillWord(page)).toHaveText("Serve carta", { timeout: 5_000 });
  await expect(desk(page).getByRole("alert", { name: "Carta finita" })).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectAroundActions(page, browser, board, REGION, "cp-scrivania-cartafinita-scuro-regione");
});
