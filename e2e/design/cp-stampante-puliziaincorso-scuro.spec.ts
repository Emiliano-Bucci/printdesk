// T34/AC6: come cp-stampante-puliziaincorso.spec.ts, con il Mac in modo scuro, contro la tavola
// cp/stampante-puliziaincorso-scuro (design/proposte-ux/cp/stampante-puliziaincorso-scuro.html, .win 1120 × 720). Riferimento:
// cp-stampante-puliziaincorso-scuro.png qui accanto (e2e/aiuti/design.ts).
import { expect, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";
import { maintenanceButton, maintenanceRow, openPrinterPage, printerTitle } from "../aiuti/stampante";

const BOARD = "cp/stampante-puliziaincorso-scuro";
/** Regione del catalogo, stampante.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/stampante-puliziaincorso-scuro: al buio, la pulizia in corso nella sua riga", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await openPrinterPage(page, "stampante-colore-basso");
  await expect(printerTitle(page, "Pronta")).toBeVisible();
  await maintenanceButton(page, "Pulisci").click();
  await maintenanceRow(page, "Pulisci le testine").getByRole("button", { name: "Pulisci le testine", exact: true }).click();
  await expect(maintenanceButton(page, "Allinea")).toBeDisabled();
  await expect(maintenanceButton(page, "Stampa")).toBeDisabled();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-stampante-puliziaincorso-scuro-finestra");
});
