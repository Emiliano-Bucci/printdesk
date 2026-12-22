// T17/AC7: la pagina 2 che arriva, al 58%, contro la tavola cp/scansione-incorso
// (design/proposte-ux/cp/scansione-incorso.html, .win 1120 × 720). Riferimento:
// cp-scansione-incorso.png qui accanto (e2e/aiuti/design.ts).
//
// Regione del catalogo (docs/design/catalogo/scansione.md, «Scansione in corso»):
// la colonna del pannello (`.insp`). Il foglio e le miniature mostrano pagine
// vere e restano fuori.
import { test } from "../fixtures";
import { secondPageUnderway } from "../aiuti/scansione";
import { boardParts, expectPartMatches, intersect } from "../aiuti/design";

const BOARD = "cp/scansione-incorso";
/** Regione del catalogo, scansione.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test("cp/scansione-incorso: la pagina 2 in corso", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { insp: ".insp" });

  // L'orologio della prova è fermo: niente settle, che aspetta fotogrammi
  await secondPageUnderway(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(400, 700);
  await page.evaluate(() => document.fonts.ready);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-scansione-incorso-pannello");
});
