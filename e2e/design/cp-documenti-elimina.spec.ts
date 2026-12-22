// T19/AC11: la domanda prima del Cestino, contro la tavola
// cp/documenti-elimina (design/proposte-ux/cp/documenti-elimina.html,
// .win 1120 × 720). Riferimento: cp-documenti-elimina.png qui accanto
// (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/documenti.md, «Spostare nel
// Cestino») è 800,300,320,420: il pannello sotto l'anteprima con sopra il
// riquadro della domanda. Si confronta quella regione, con la tolleranza
// dell'AC.
//
// L'app nello stato della tavola: lo scenario "documenti", Documenti, clic su
// Bolletta luce, Elimina, il mouse lontano.
import { docCard, docCards, docPanel, expect, openSection, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";

const BOARD = "cp/documenti-elimina";
/** Regione del catalogo, documenti.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 300, width: 320, height: 420 };

test("cp/documenti-elimina: la domanda sul Cestino", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await openSection(page, "Documenti", { scenario: "documenti" });
  await expect(docCards(page)).toHaveCount(24);
  await docCard(page, "Bolletta luce").click();
  const panel = docPanel(page);
  const preview = panel.locator("img").first();
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  await panel.getByRole("button", { name: "Elimina", exact: true }).click();
  await expect(page.getByText("Spostare nel Cestino?", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sposta nel Cestino", exact: true })).toBeVisible();
  await page.mouse.move(WINDOW.width - 20, 8);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-documenti-elimina-pannello");
});
