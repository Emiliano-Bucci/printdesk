// T34/AC3: come cp-stampante-riposo.spec.ts, con il Mac in modo scuro, contro la tavola
// cp/stampante-riposo-scuro (design/proposte-ux/cp/stampante-riposo-scuro.html, .win 1120 × 720). Riferimento:
// cp-stampante-riposo-scuro.png qui accanto (e2e/aiuti/design.ts).
import { expect, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";
import { cartridge, openPrinterPage, printerList, printerTitle } from "../aiuti/stampante";

const BOARD = "cp/stampante-riposo-scuro";
/** Regione del catalogo, stampante.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/stampante-riposo-scuro: al buio, la pagina Stampante con la stampante a riposo", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await openPrinterPage(page, "stampante-a-riposo");
  await expect(printerTitle(page, "A riposo")).toBeVisible();
  await expect(cartridge(page, "Colore", 12)).toBeVisible();
  await expect(printerList(page, "Dalle altre app").getByRole("button", { name: /^Aggiungi\b/ })).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-stampante-riposo-scuro-finestra");
});
