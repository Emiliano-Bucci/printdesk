// T20/AC9: la pagina Stampante quando la stampante non risponde, contro la
// tavola cp/stampante-nonrisponde (design/proposte-ux/cp/stampante-nonrisponde.html,
// .win 1120 × 720). Riferimento: cp-stampante-nonrisponde.png qui accanto
// (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/stampante.md, «Non risponde:
// cosa controllare») è tutta la finestra, 0,0,1120,720: si confronta intera,
// con la tolleranza dell'AC (0,5%) e la soglia di design.threshold.
//
// L'app nello stato della tavola: lo scenario "stampante-non-risponde"
// (src/e2e/scenarios/cp-stampante.ts: nessuna risposta, nessuna stampante in
// rete, il dettaglio tecnico della tavola) con l'ultimo stato salvato di
// "stampante-colore-basso" (nero all'80%, colore al 12%). L'ora è fissa alle
// 10.33 di oggi: openApp salva l'ultimo stato un minuto prima, cioè alle
// 10.32 della tavola. Poi la pagina Stampante dalla barra laterale, il mouse
// lontano. I semafori della finestra si aggiungono dove li mette la tavola.
import { expect, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";
import { cartridge, findAgain, openPrinterPage, printerTitle } from "../aiuti/stampante";

const BOARD = "cp/stampante-nonrisponde";
/** Regione del catalogo, stampante.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 720 };
/** L'ora delle prove: l'ultimo contatto, un minuto prima, è alle 10.32 */
const NOW = new Date(2026, 11, 22, 10, 33, 0);

test("cp/stampante-nonrisponde: la pagina Stampante quando la stampante non risponde", async ({ page, browser }) => {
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

  await expectPartMatches(page, browser, board.png, REGION, "cp-stampante-nonrisponde-finestra");
});
