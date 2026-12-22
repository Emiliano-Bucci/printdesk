// T19/AC9: Documenti con una scansione scelta, contro la tavola
// cp/documenti-scansione (design/proposte-ux/cp/documenti-scansione.html,
// .win 1120 × 720). Riferimento: cp-documenti-scansione.png qui accanto
// (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/documenti.md, «Una scansione
// scelta») è 800,300,320,420: il pannello sotto l'anteprima. Si confronta
// quella regione, con la tolleranza dell'AC.
//
// L'app nello stato della tavola: lo scenario "documenti" (le 24 scansioni di
// ARCHIVE_24, all'ora SCAN_NOW), Documenti, clic su Bolletta luce, il mouse
// lontano.
import { docCard, docCards, docPanel, expect, openSection, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";

const BOARD = "cp/documenti-scansione";
/** Regione del catalogo, documenti.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 300, width: 320, height: 420 };

test("cp/documenti-scansione: una scansione scelta", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await openSection(page, "Documenti", { scenario: "documenti" });
  await expect(docCards(page)).toHaveCount(24);
  await docCard(page, "Bolletta luce").click();
  const preview = docPanel(page).locator("img").first();
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  await expect(docPanel(page).getByText("Scansionata oggi alle 9.12", { exact: true })).toBeVisible();
  await page.mouse.move(WINDOW.width - 20, 8);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-documenti-scansione-pannello");
});
