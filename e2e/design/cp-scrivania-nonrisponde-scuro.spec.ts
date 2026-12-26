// T27/AC2: come cp-scrivania-nonrisponde.spec.ts, con il Mac in modo scuro, contro la tavola
// cp/scrivania-nonrisponde-scuro (design/proposte-ux/cp/scrivania-nonrisponde-scuro.html, .win 1120 × 720).
// Riferimento: cp-scrivania-nonrisponde-scuro.png qui accanto (e2e/aiuti/design.ts).
import { desk, expect, openApp, pillWord, settle, test } from "../fixtures";
import { boardParts, DESK_ACTIONS, drawWindowButtons, expectAroundActions, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-nonrisponde-scuro";
/** Regione del catalogo, scrivania.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 446 };
/** 10.33 a Roma: l'ultimo contatto salvato da openApp è alle 10.32 */
const NOW = Date.parse("2026-12-15T10:33:00+01:00");

test.use({ colorScheme: "dark" });

test("cp/scrivania-nonrisponde-scuro: al buio, la stampante non risponde", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, DESK_ACTIONS);

  await page.clock.setFixedTime(NOW);
  await openApp(page, { scenario: "non-risponde-documenti", savedStatus: "pronta" });
  await expect(pillWord(page)).toHaveText("Non risponde");
  await expect(desk(page).getByRole("region", { name: "La stampante non risponde" })).toBeVisible();
  await expect(desk(page).getByRole("region", { name: "Recenti" }).getByRole("listitem").first()).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectAroundActions(page, browser, board, REGION, "cp-scrivania-nonrisponde-scuro-regione");
});
