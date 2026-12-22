// T26/AC3: come cp-scrivania-trascina.spec.ts, con il Mac in modo scuro, contro la tavola
// cp/scrivania-trascina-scuro (design/proposte-ux/cp/scrivania-trascina-scuro.html, .win 1120 × 720).
// Riferimento: cp-scrivania-trascina-scuro.png qui accanto (e2e/aiuti/design.ts).
import { PRINTS_NOW } from "../../src/e2e/scenarios";
import { desk, expect, openApp, settle, test, zoneWord } from "../fixtures";
import { dragFileOver } from "../aiuti/scrivania";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-trascina-scuro";
/** Regione del catalogo, scrivania.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 376 };

test.use({ colorScheme: "dark" });

test("cp/scrivania-trascina-scuro: al buio, mentre si trascina un file", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario: "documenti-stampe" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  const recents = desk(page).getByRole("region", { name: "Recenti" });
  await expect(recents.getByRole("listitem").first()).toBeVisible();
  for (const img of await recents.locator("img").all()) {
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
  }
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);

  await dragFileOver(page, "relazione.pdf");
  await expect(page.getByText("Lascia qui relazione.pdf", { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-scrivania-trascina-scuro-regione");
});
