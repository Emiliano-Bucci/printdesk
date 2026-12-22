// T21/AC4: la pagina Stampante con la conferma della pulizia aperta nella
// riga, contro la tavola cp/stampante-pulizia
// (design/proposte-ux/cp/stampante-pulizia.html, .win 1120 × 720).
// Riferimento: cp-stampante-pulizia.png qui accanto (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/stampante.md, «Conferma
// della pulizia») è tutta la finestra, 0,0,1120,720: si confronta intera, con
// la tolleranza dell'AC (0,5%) e la soglia di design.threshold.
//
// L'app nello stato della tavola: lo scenario "stampante-colore-basso"
// (src/e2e/scenarios/cp-stampante.ts: nero all'80%, colore al 12%, i comandi
// "clean", "align", "test-page" di DETAILS, i 24 documenti di ARCHIVE_24; la
// tavola dice «Pronta · colore al 12%»), la pagina Stampante dalla barra
// laterale, «Pulisci» nella riga Pulisci le testine, il mouse lontano. I
// semafori della finestra si aggiungono dove li mette la tavola.
import { expect, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";
import { maintenanceButton, maintenanceRow, openPrinterPage, printerTitle } from "../aiuti/stampante";

const BOARD = "cp/stampante-pulizia";
/** Regione del catalogo, stampante.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 720 };

test("cp/stampante-pulizia: la conferma della pulizia aperta nella riga", async ({ page, browser }) => {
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

  await expectPartMatches(page, browser, board.png, REGION, "cp-stampante-pulizia-finestra");
});
