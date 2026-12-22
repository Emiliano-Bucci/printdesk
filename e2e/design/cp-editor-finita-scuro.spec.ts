// T31/AC5: al buio, il pannello con tre fogli usciti e la stampa salvata, contro la
// tavola cp/editor-finita-scuro (design/proposte-ux/cp/editor-finita-scuro.html, .win
// 1120 × 720). Riferimento: cp-editor-finita-scuro.png qui accanto
// (e2e/aiuti/design.ts).
//
// Regione del catalogo (docs/design/catalogo/stampa.md, «Stampa finita»):
// 800,0,320,720. Il confronto prende il pannello (`.insp`), sotto la barra del
// titolo, che è di altri task. Nel foglietto accanto al nome la tavola mostra
// una pagina di esempio e l'app delle righe: si confronta il foglio, non quello
// che c'è scritto.
//
// Come cp-editor-finita.spec.ts, con il Mac in modo scuro (`colorScheme: "dark"`).
import { expect, openPrint, printButton, settle, test } from "../fixtures";
import { boardParts, expectPartMatches, intersect, WINDOW } from "../aiuti/design";
import { expectStep, runPanel, runTitle } from "../aiuti/stampa";

const BOARD = "cp/editor-finita-scuro";
/** Regione del catalogo, stampa.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/editor-finita-scuro: al buio, il pannello con tre fogli usciti e la stampa salvata", async ({ page, browser }) => {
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

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-editor-finita-scuro-pannello");
});
