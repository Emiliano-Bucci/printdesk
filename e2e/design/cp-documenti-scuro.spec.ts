// T33/AC1: al buio, Documenti con una stampa scelta, contro la tavola
// cp/documenti-scuro (design/proposte-ux/cp/documenti-scuro.html,
// .win 1120 × 720). Riferimento: cp-documenti-scuro.png qui accanto
// (e2e/aiuti/design.ts).
//
// Come cp-documenti.spec.ts, con il Mac in modo scuro (`colorScheme: "dark"`,
// prefers-color-scheme: l'app segue il Mac). La regione del catalogo
// (docs/design/catalogo/documenti.md, «Una stampa scelta», tavola scura) è
// 800,300,320,420: il pannello del documento scelto sotto l'anteprima. Si
// confronta quella regione, con la tolleranza dell'AC.
//
// L'app nello stato della tavola: lo scenario "documenti-stampe", Documenti,
// le miniature arrivate, clic su relazione.pdf, il mouse lontano.
import { docCard, docCards, docPanel, expect, openSection, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";

const BOARD = "cp/documenti-scuro";
/** Regione del catalogo, documenti.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 300, width: 320, height: 420 };

test.use({ colorScheme: "dark" });

test("cp/documenti-scuro: al buio, una stampa scelta", async ({ page, browser }) => {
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

  await expectPartMatches(page, browser, board.png, REGION, "cp-documenti-scuro-pannello");
});
