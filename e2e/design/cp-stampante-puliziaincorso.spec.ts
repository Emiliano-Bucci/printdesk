// T21/AC5: la pagina Stampante con la pulizia in corso nella sua riga, contro
// la tavola cp/stampante-puliziaincorso
// (design/proposte-ux/cp/stampante-puliziaincorso.html, .win 1120 × 720).
// Riferimento: cp-stampante-puliziaincorso.png qui accanto
// (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/stampante.md, «Pulizia in
// corso») è tutta la finestra, 0,0,1120,720: si confronta intera, con la
// tolleranza dell'AC (0,5%) e la soglia di design.threshold.
//
// L'app nello stato della tavola: lo scenario "stampante-colore-basso"
// (src/e2e/scenarios/cp-stampante.ts, come cp-stampante-pulizia), la pagina
// Stampante dalla barra laterale, «Pulisci» e poi «Pulisci le testine» nella
// riga; il finto backend tiene la stampante occupata 150 s («al massimo 3
// minuti»). Si fotografa appena partita, con gli altri comandi già spenti; il
// mouse lontano e i semafori della finestra dove li mette la tavola.
import { expect, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";
import { maintenanceButton, maintenanceRow, openPrinterPage, printerTitle } from "../aiuti/stampante";

const BOARD = "cp/stampante-puliziaincorso";
/** Regione del catalogo, stampante.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 720 };

test("cp/stampante-puliziaincorso: la pulizia in corso nella sua riga", async ({ page, browser }) => {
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

  await expectPartMatches(page, browser, board.png, REGION, "cp-stampante-puliziaincorso-finestra");
});
