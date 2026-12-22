// T31/AC6: al buio, il pannello con rifiutata al foglio 2 di 3, contro la
// tavola cp/editor-nonriuscita-scuro (design/proposte-ux/cp/editor-nonriuscita-scuro.html, .win
// 1120 × 720). Riferimento: cp-editor-nonriuscita-scuro.png qui accanto
// (e2e/aiuti/design.ts).
//
// Regione del catalogo (docs/design/catalogo/stampa.md, «Stampa non riuscita»):
// 800,0,320,720. Il confronto prende il pannello (`.insp`), sotto la barra del
// titolo, che è di altri task. Nel foglietto accanto al nome la tavola mostra
// una pagina di esempio e l'app delle righe: si confronta il foglio, non quello
// che c'è scritto.
//
// Come cp-editor-nonriuscita.spec.ts, con il Mac in modo scuro (`colorScheme: "dark"`).
import { expect, openPrint, printButton, settle, test } from "../fixtures";
import { boardParts, expectPartMatches, intersect, WINDOW } from "../aiuti/design";
import { expectStep, rejectSheet, runTitle } from "../aiuti/stampa";

const BOARD = "cp/editor-nonriuscita-scuro";
/** Regione del catalogo, stampa.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/editor-nonriuscita-scuro: al buio, il pannello con rifiutata al foglio 2 di 3", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { insp: ".insp" });

  await openPrint(page);
  await rejectSheet(page, 2);
  await printButton(page).click();
  await expect(runTitle(page, "Stampa non riuscita")).toBeVisible({ timeout: 15_000 });
  await expectStep(page, "Inviate alla stampante", "fermo", "Rifiutata al foglio 2");

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(400, WINDOW.height - 200);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-editor-nonriuscita-scuro-pannello");
});
