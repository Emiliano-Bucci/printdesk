// T32/AC3: al buio, tre pagine dal vetro, contro la tavola cp/scansione-piupagine-scuro
// (design/proposte-ux/cp/scansione-piupagine-scuro.html, .win 1120 × 720). Riferimento:
// cp-scansione-piupagine-scuro.png qui accanto (e2e/aiuti/design.ts).
//
// Regione del catalogo (docs/design/catalogo/scansione.md, «Più pagine dal vetro»):
// la colonna del pannello (`.insp`). Il foglio e le miniature mostrano pagine
// vere e restano fuori.
import { settle, test } from "../fixtures";
import { openScanMode, scanGlassPages } from "../aiuti/scansione";
import { boardParts, expectPartMatches, intersect } from "../aiuti/design";

const BOARD = "cp/scansione-piupagine-scuro";
/** Regione del catalogo, scansione.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/scansione-piupagine-scuro: al buio, tre pagine dal vetro", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { insp: ".insp" });

  await openScanMode(page);
  await scanGlassPages(page, 3);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(400, 700);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-scansione-piupagine-scuro-pannello");
});
