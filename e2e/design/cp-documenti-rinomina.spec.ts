// T19/AC10: la rinomina con un nome già usato, contro la tavola
// cp/documenti-rinomina (design/proposte-ux/cp/documenti-rinomina.html,
// .win 1120 × 720). Riferimento: cp-documenti-rinomina.png qui accanto
// (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/documenti.md, «Rinomina con
// un nome già usato») è 800,300,320,420: il pannello sotto l'anteprima, con
// il campo del nome in errore. Si confronta quella regione, con la
// tolleranza dell'AC.
//
// L'app nello stato della tavola: lo scenario "documenti", Documenti, clic su
// Bolletta luce, Rinomina, `Bolletta gas` nel campo, il mouse lontano.
import { docCard, docCards, docPanel, expect, openSection, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";

const BOARD = "cp/documenti-rinomina";
/** Regione del catalogo, documenti.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 300, width: 320, height: 420 };

test("cp/documenti-rinomina: un nome già usato", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await openSection(page, "Documenti", { scenario: "documenti" });
  await expect(docCards(page)).toHaveCount(24);
  await docCard(page, "Bolletta luce").click();
  const panel = docPanel(page);
  const preview = panel.locator("img").first();
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  await panel.getByRole("button", { name: "Rinomina", exact: true }).click();
  await panel.getByRole("textbox").fill("Bolletta gas");
  await expect(panel.getByText("C'è già un documento con questo nome", { exact: true })).toBeVisible();
  await page.mouse.move(WINDOW.width - 20, 8);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-documenti-rinomina-pannello");
});
