// T37/AC1: al buio, la scheda Salva contro la tavola cp/editor-salva-scuro
// (design/proposte-ux/cp/editor-salva-scuro.html, .win 1120 × 720). Riferimento:
// cp-editor-salva-scuro.png qui accanto (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/salva.md, «Pannello Salva»)
// è 800,0,320,720: la colonna del pannello, dalla barra del titolo in giù
// (`.insp` nella tavola). La colonna delle pagine e l'anteprima sono pagine
// vere nell'app e restano fuori.
//
// L'app nello stato della tavola: la scansione delle 9.40 aperta da Documenti con la
// pagina 1 ritagliata, scheda Salva (e2e/aiuti/salva.ts), il fuoco tolto e il mouse
// sull'anteprima, con il Mac in modo scuro.
import { settle, test } from "../fixtures";
import { apriSalva } from "../aiuti/salva";
import { boardParts, expectPartMatches, intersect } from "../aiuti/design";

const BOARD = "cp/editor-salva-scuro";
/** Regione del catalogo, salva.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/editor-salva-scuro: al buio, pannello Salva", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { insp: ".insp" });

  await apriSalva(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(400, 700);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-editor-salva-scuro-pannello");
});
