// T34/AC4: come cp-stampante-nonrisponde.spec.ts, con il Mac in modo scuro, contro la tavola
// cp/stampante-nonrisponde-scuro (design/proposte-ux/cp/stampante-nonrisponde-scuro.html, .win 1120 × 720). Riferimento:
// cp-stampante-nonrisponde-scuro.png qui accanto (e2e/aiuti/design.ts).
import { expect, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";
import { cartridge, findAgain, openPrinterPage, printerTitle } from "../aiuti/stampante";

const BOARD = "cp/stampante-nonrisponde-scuro";
/** Regione del catalogo, stampante.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 720 };
/** L'ora delle prove: l'ultimo contatto, un minuto prima, è alle 10.32 */
const NOW = new Date(2026, 11, 22, 10, 33, 0);

test.use({ colorScheme: "dark" });

test("cp/stampante-nonrisponde-scuro: al buio, la pagina Stampante quando la stampante non risponde", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await page.clock.setFixedTime(NOW);
  await openPrinterPage(page, "stampante-non-risponde", { savedStatus: "stampante-colore-basso" });
  await expect(printerTitle(page, "Non risponde")).toBeVisible();
  await expect(findAgain(page)).toBeVisible();
  await expect(cartridge(page, "Colore", 12)).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-stampante-nonrisponde-scuro-finestra");
});
