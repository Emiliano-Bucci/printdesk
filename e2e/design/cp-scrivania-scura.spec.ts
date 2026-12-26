// T26/AC1: come cp-scrivania.spec.ts, con il Mac in modo scuro, contro la tavola
// cp/scrivania-scura (design/proposte-ux/cp/scrivania-scura.html, .win 1120 × 720).
// Riferimento: cp-scrivania-scura.png qui accanto (e2e/aiuti/design.ts).
import { PRINTS_NOW } from "../../src/e2e/scenarios";
import { desk, expect, openApp, settle, test, zoneWord } from "../fixtures";
import { boardParts, DESK_ACTIONS, drawWindowButtons, expectAroundActions, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-scura";
/** Regione del catalogo, scrivania.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 410 };

test.use({ colorScheme: "dark" });

test("cp/scrivania-scura: al buio, pronta, con i recenti", async ({ page, browser }) => {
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

  await expectAroundActions(page, browser, board, REGION, "cp-scrivania-scura-regione");
});
