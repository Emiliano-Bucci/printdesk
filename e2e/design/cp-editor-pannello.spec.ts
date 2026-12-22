// T13/AC8: il pannello Stampa con relazione.pdf di 3 pagine e il preset
// Documento, contro la tavola cp/editor (design/proposte-ux/cp/editor.html,
// .win 1120 × 720). Riferimento: cp-editor.png qui accanto, lo stesso della
// cornice di T12 (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/editor.md, «Pannello Stampa,
// preset Documento») è 800,0,320,720: la colonna del pannello, dalla barra
// del titolo in giù (`.insp` nella tavola). La cornice resta a
// cp-editor.spec.ts.
//
// L'app nello stato della tavola: scenario "pronta" (INKS_OK: nero 80,
// colore 70), relazione.pdf di makePdf(3) con la pagina 3 tolta dalla
// colonna (la tavola dice «2 fogli A4» e «Stampa 2 pagine»), il preset
// Documento, il fuoco tolto e il mouse sull'anteprima.
import { expect, makePdf, openPrint, settle, test } from "../fixtures";
import { boardParts, expectPartMatches, intersect } from "../aiuti/design";

const BOARD = "cp/editor";
/** Regione del catalogo, editor.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test("cp/editor: pannello Stampa con il preset Documento", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { insp: ".insp" });

  await openPrint(page, { file: { name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) } });
  const strip = page.getByRole("main").getByRole("region", { name: "Pagine" });
  await strip.getByRole("checkbox", { name: "Stampa la pagina 3" }).uncheck();
  const panel = page.getByRole("complementary", { name: "Pannello" });
  await expect(panel.getByRole("button", { name: "Stampa 2 pagine", exact: true })).toBeEnabled({ timeout: 10_000 });

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(400, 700);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-editor-pannello-stampa");
});
