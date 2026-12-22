// T34/AC5: come cp-stampante-pulizia.spec.ts, con il Mac in modo scuro, contro la tavola
// cp/stampante-pulizia-scuro (design/proposte-ux/cp/stampante-pulizia-scuro.html, .win 1120 × 720). Riferimento:
// cp-stampante-pulizia-scuro.png qui accanto (e2e/aiuti/design.ts).
import { expect, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";
import { maintenanceButton, maintenanceRow, openPrinterPage, printerTitle } from "../aiuti/stampante";

const BOARD = "cp/stampante-pulizia-scuro";
/** Regione del catalogo, stampante.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/stampante-pulizia-scuro: al buio, la conferma della pulizia aperta nella riga", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await openPrinterPage(page, "stampante-colore-basso");
  await expect(printerTitle(page, "Pronta")).toBeVisible();
  await maintenanceButton(page, "Pulisci").click();
  const clean = maintenanceRow(page, "Pulisci le testine");
  await expect(clean.getByRole("button", { name: "Pulisci le testine", exact: true })).toBeVisible();
  await expect(clean.getByRole("button", { name: "Annulla", exact: true })).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-stampante-pulizia-scuro-finestra");
});
