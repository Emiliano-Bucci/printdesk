// T37/AC3: al buio, il ritaglio su una scansione con i bordi trovati, contro la
// tavola cp/ritaglio-scuro (design/proposte-ux/cp/ritaglio-scuro.html, .win 1120 × 720).
// Riferimento: cp-ritaglio-scuro.png qui accanto (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/ritaglio.md, «Bordi trovati»)
// è 800,0,320,720: la colonna dei controlli e il pezzo di barra del titolo
// sopra di lei. Il palco resta fuori: nell'app la pagina è una foto vera.
//
// L'app nello stato della tavola: la foto del foglio storto di e2e/crop (208 ×
// 295 mm, ruotato di 2,2°), Ritaglia, i bordi trovati, il fuoco tolto e il
// mouse sulla barra del titolo.
import { expect, openPrint, settle, test } from "../fixtures";
import { boardParts, expectPartMatches } from "../aiuti/design";
import { crookedSheet, cropPanel, openCrop } from "../aiuti/ritaglio";

const BOARD = "cp/ritaglio-scuro";
/** Regione del catalogo, ritaglio.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/ritaglio-scuro: al buio, la colonna dei controlli con i bordi trovati", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await openPrint(page, { file: crookedSheet() });
  await openCrop(page);
  await expect(cropPanel(page).getByText("+2,2°", { exact: true })).toBeVisible();

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(400, 20);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-ritaglio-scuro-colonna");
});
