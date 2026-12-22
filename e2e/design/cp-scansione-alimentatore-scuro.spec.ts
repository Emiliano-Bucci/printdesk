// T32/AC4: al buio, l'alimentatore inceppato dopo due pagine, contro la tavola cp/scansione-alimentatore-scuro
// (design/proposte-ux/cp/scansione-alimentatore-scuro.html, .win 1120 × 720). Riferimento:
// cp-scansione-alimentatore-scuro.png qui accanto (e2e/aiuti/design.ts).
//
// Regione del catalogo (docs/design/catalogo/scansione.md, «Dall'alimentatore, incompleta»):
// la colonna del pannello (`.insp`). Il foglio e le miniature mostrano pagine
// vere e restano fuori.
import { settle, test } from "../fixtures";
import { jamAfterTwo } from "../aiuti/scansione";
import { boardParts, expectPartMatches, intersect } from "../aiuti/design";

const BOARD = "cp/scansione-alimentatore-scuro";
/** Regione del catalogo, scansione.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/scansione-alimentatore-scuro: al buio, l'alimentatore inceppato dopo due pagine", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { insp: ".insp" });

  await jamAfterTwo(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(400, 700);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-scansione-alimentatore-scuro-pannello");
});
