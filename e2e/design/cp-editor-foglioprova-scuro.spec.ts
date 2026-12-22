// T31/AC4: al buio, il pannello con il foglio di prova stampato, una risposta su due, contro la
// tavola cp/editor-foglioprova-scuro (design/proposte-ux/cp/editor-foglioprova-scuro.html, .win
// 1120 × 720). Riferimento: cp-editor-foglioprova-scuro.png qui accanto
// (e2e/aiuti/design.ts).
//
// Regione del catalogo (docs/design/catalogo/stampa.md, «Foglio di prova»):
// 800,0,320,720. Il confronto prende il pannello (`.insp`), sotto la barra del
// titolo, che è di altri task. Nel foglietto accanto al nome la tavola mostra
// una pagina di esempio e l'app delle righe: si confronta il foglio, non quello
// che c'è scritto.
//
// Come cp-editor-foglioprova.spec.ts, con il Mac in modo scuro (`colorScheme: "dark"`).
import { expect, openPrint, settle, test } from "../fixtures";
import { boardParts, expectPartMatches, intersect, WINDOW } from "../aiuti/design";
import { expectStep, printTestSheet, runTitle, testQuestion } from "../aiuti/stampa";

const BOARD = "cp/editor-foglioprova-scuro";
/** Regione del catalogo, stampa.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/editor-foglioprova-scuro: al buio, il pannello con il foglio di prova stampato, una risposta su due", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { insp: ".insp" });

  await openPrint(page);
  await printTestSheet(page);
  await testQuestion(page, /^Dietro all'1/).getByRole("button", { name: "2", exact: true }).click();
  await expect(runTitle(page, "Foglio di prova")).toBeVisible();
  await expectStep(page, "Le tue risposte", "in corso", "1 su 2");

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(400, WINDOW.height - 200);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-editor-foglioprova-scuro-pannello");
});
