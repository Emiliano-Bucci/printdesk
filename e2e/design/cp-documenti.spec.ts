// T19/AC8: Documenti con una stampa scelta, contro la tavola cp/documenti
// (design/proposte-ux/cp/documenti.html, .win 1120 × 720). Riferimento:
// cp-documenti.png qui accanto (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/documenti.md, «Una stampa
// scelta») è 800,300,320,420: il pannello del documento scelto sotto
// l'anteprima, che nell'app è una pagina vera. Si confronta quella regione,
// con la tolleranza dell'AC.
//
// L'app nello stato della tavola: lo scenario "documenti-stampe" (le 24
// scansioni di ARCHIVE_24 e le 4 stampe di PRINTS, all'ora PRINTS_NOW),
// Documenti, le miniature arrivate, clic su relazione.pdf, il mouse lontano.
import { docCard, docCards, docPanel, expect, openSection, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";

const BOARD = "cp/documenti";
/** Regione del catalogo, documenti.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 300, width: 320, height: 420 };

test("cp/documenti: una stampa scelta", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await openSection(page, "Documenti", { scenario: "documenti-stampe" });
  await expect(docCards(page)).toHaveCount(28);
  await docCard(page, "relazione.pdf").click();
  const preview = docPanel(page).locator("img").first();
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  await expect(docPanel(page).getByText("Ristampa così").first()).toBeVisible();
  await page.mouse.move(WINDOW.width - 20, 8);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-documenti-pannello");
});
