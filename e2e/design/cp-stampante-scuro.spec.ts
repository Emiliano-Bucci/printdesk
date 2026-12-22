// T34/AC1: come cp-stampante.spec.ts, con il Mac in modo scuro, contro la tavola
// cp/stampante-scuro (design/proposte-ux/cp/stampante-scuro.html, .win 1120 × 720). Riferimento:
// cp-stampante-scuro.png qui accanto (e2e/aiuti/design.ts).
import { expect, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";
import { cartridge, openPrinterPage, printerList, printerTitle } from "../aiuti/stampante";

const BOARD = "cp/stampante-scuro";
/** Regione del catalogo, stampante.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/stampante-scuro: al buio, la pagina Stampante pronta con il colore al 12%", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await openPrinterPage(page, "stampante-colore-basso");
  await expect(printerTitle(page, "Pronta")).toBeVisible();
  await expect(cartridge(page, "Colore", 12)).toBeVisible();
  await expect(printerList(page, "Dalle altre app").getByRole("button", { name: /^Aggiungi\b/ })).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-stampante-scuro-finestra");
});
