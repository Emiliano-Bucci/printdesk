// T16/AC7: il pannello con la stampa ferma al foglio 2 di 3, contro la
// tavola cp/editor-incorso (design/proposte-ux/cp/editor-incorso.html, .win
// 1120 × 720). Riferimento: cp-editor-incorso.png qui accanto
// (e2e/aiuti/design.ts).
//
// Regione del catalogo (docs/design/catalogo/stampa.md, «Stampa in corso»):
// 800,0,320,720. Il confronto prende il pannello (`.insp`), sotto la barra del
// titolo, che è di altri task. Nel foglietto accanto al nome la tavola mostra
// una pagina di esempio e l'app delle righe: si confronta il foglio, non quello
// che c'è scritto.
//
// Scenario "pronta": dalla Scrivania relazione.pdf di
// makePdf(3), Stampa, i lavori trattenuti appena il foglio 2 è nella stampante.
import { expect, holdJobs, openApp, pillWord, settle, test } from "../fixtures";
import { boardParts, expectPartMatches, intersect, WINDOW } from "../aiuti/design";
import { printHeldAtSheet } from "../aiuti/scrivania";
import { expectStep, runTitle } from "../aiuti/stampa";

const BOARD = "cp/editor-incorso";
/** Regione del catalogo, stampa.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test("cp/editor-incorso: il pannello con la stampa ferma al foglio 2 di 3", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { insp: ".insp" });

  await openApp(page);
  await expect(pillWord(page)).toHaveText("Pronta");
  await printHeldAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
  await expect(runTitle(page, "Stampa in corso")).toBeVisible();
  await expectStep(page, "Inviate alla stampante", "in corso", "Foglio 2 di 3");
  await expectStep(page, "Pagine pronte", "fatto", "3 di 3");

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(400, WINDOW.height - 200);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-editor-incorso-pannello");

  await holdJobs(page, false);
});
