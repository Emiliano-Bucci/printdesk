// T16/AC11: il pannello con tre fogli usciti e la stampa salvata, contro la
// tavola cp/editor-finita (design/proposte-ux/cp/editor-finita.html, .win
// 1120 × 720). Riferimento: cp-editor-finita.png qui accanto
// (e2e/aiuti/design.ts).
//
// Regione del catalogo (docs/design/catalogo/stampa.md, «Stampa finita»):
// 800,0,320,720. Il confronto prende il pannello (`.insp`), sotto la barra del
// titolo, che è di altri task. Nel foglietto accanto al nome la tavola mostra
// una pagina di esempio e l'app delle righe: si confronta il foglio, non quello
// che c'è scritto.
//
// Scenario "pronta": relazione.pdf di makePdf(3)
// stampata fino in fondo e salvata in Documenti.
import { expect, openPrint, printButton, settle, test } from "../fixtures";
import { boardParts, expectPartMatches, intersect, WINDOW } from "../aiuti/design";
import { expectStep, runPanel, runTitle } from "../aiuti/stampa";

const BOARD = "cp/editor-finita";
/** Regione del catalogo, stampa.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test("cp/editor-finita: il pannello con tre fogli usciti e la stampa salvata", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { insp: ".insp" });

  await openPrint(page);
  await printButton(page).click();
  await expect(runTitle(page, "Stampa finita")).toBeVisible({ timeout: 20_000 });
  await expectStep(page, "Fogli usciti", "fatto", "3 di 3");
  await expect(runPanel(page).getByText("Salvata in Documenti: la ristampi uguale quando vuoi.")).toBeVisible();

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(400, WINDOW.height - 200);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-editor-finita-pannello");
});
