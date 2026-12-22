// Al buio, chiudere con tre pagine non salvate, contro la tavola cp/scansione-chiudi-scuro
// (design/proposte-ux/cp/scansione-chiudi-scuro.html, .win 1120 × 720). Riferimento:
// cp-scansione-chiudi-scuro.png qui accanto (e2e/aiuti/design.ts).
//
// Regione del catalogo (docs/design/catalogo/scansione.md, «Chiudere senza salvare»):
// il riquadro della domanda (`.pop`). Sotto ci sono le miniature e il foglio, con
// pagine vere: restano fuori.
import { editorClose } from "../aiuti/editor";
import { expect, settle, test } from "../fixtures";
import { openScanMode, scanGlassPages } from "../aiuti/scansione";
import { boardParts, expectPartMatches, intersect } from "../aiuti/design";

const BOARD = "cp/scansione-chiudi-scuro";
/** Regione del catalogo, scansione.md: x,y,larghezza,altezza */
const REGION = { x: 82, y: 60, width: 290, height: 152 };

test.use({ colorScheme: "dark" });

test("cp/scansione-chiudi-scuro: al buio, la domanda prima di chiudere", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { pop: ".pop" });

  await openScanMode(page);
  await scanGlassPages(page, 3);
  await editorClose(page).click();
  await expect(page.getByRole("alertdialog", { name: "Chiudere senza salvare?" })).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(400, 700);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.pop), "cp-scansione-chiudi-scuro-domanda");
});
