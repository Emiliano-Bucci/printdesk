// T13/AC9: il pannello Stampa con una foto e il preset Foto, contro la tavola
// cp/editor-foto (design/proposte-ux/cp/editor-foto.html, .win 1120 × 720).
// Riferimento: cp-editor-foto.png qui accanto (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/editor.md, «Preset Foto con
// senza bordi») è 800,0,320,720: la colonna del pannello, dalla barra del
// titolo in giù (`.insp` nella tavola).
//
// L'app nello stato della tavola: scenario "foto-senza-bordi" (il 10 × 15
// fotografico lucido senza bordi, INKS_OK: nero 80, colore 70), una foto sola
// di makePng, il preset Foto scelto (10×15 lucida, Senza bordi, qualità
// Alta), il fuoco tolto e il mouse sull'anteprima.
import { expect, makePng, openPrint, settle, test } from "../fixtures";
import { boardParts, expectPartMatches, intersect } from "../aiuti/design";

const BOARD = "cp/editor-foto";
/** Regione del catalogo, editor.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test("cp/editor-foto: pannello Stampa con il preset Foto", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { insp: ".insp" });

  await openPrint(page, {
    scenario: "foto-senza-bordi",
    file: { name: "foto-mare.png", mimeType: "image/png", buffer: makePng(1600, 1200) },
  });
  const panel = page.getByRole("complementary", { name: "Pannello" });
  await panel.getByRole("button", { name: /^Foto\b/ }).click();
  await expect(panel.getByRole("button", { name: /^Foto\b/ })).toHaveAttribute("aria-pressed", "true");
  // Le carte senza bordi arrivate: si può stampare
  await expect(panel.getByRole("button", { name: "Stampa la foto", exact: true })).toBeEnabled({ timeout: 10_000 });

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(400, 700);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-editor-foto-pannello-stampa");
});
