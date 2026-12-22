// T32/AC1: al buio, la scansione pronta dal vetro, contro la tavola cp/scansione-scuro
// (design/proposte-ux/cp/scansione-scuro.html, .win 1120 × 720). Riferimento:
// cp-scansione-scuro.png qui accanto (e2e/aiuti/design.ts).
//
// Regione del catalogo (docs/design/catalogo/scansione.md, «Pronta, dal vetro»):
// tutta la finestra: prima della prima pagina non ci sono anteprime. I
// semafori li disegna macOS: si aggiungono dove li mette la tavola.
import { settle, test } from "../fixtures";
import { openScanMode } from "../aiuti/scansione";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";

const BOARD = "cp/scansione-scuro";
/** Regione del catalogo, scansione.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, ...WINDOW };

test.use({ colorScheme: "dark" });

test("cp/scansione-scuro: al buio, pronta dal vetro", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await openScanMode(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(400, 700);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-scansione-scuro-finestra");
});
