// T16/AC10: il pannello con il foglio di prova stampato, una risposta su due, contro la
// tavola cp/editor-foglioprova (design/proposte-ux/cp/editor-foglioprova.html, .win
// 1120 × 720). Riferimento: cp-editor-foglioprova.png qui accanto
// (e2e/aiuti/design.ts).
//
// Regione del catalogo (docs/design/catalogo/stampa.md, «Foglio di prova»):
// 800,0,320,720. Il confronto prende il pannello (`.insp`), sotto la barra del
// titolo, che è di altri task. Nel foglietto accanto al nome la tavola mostra
// una pagina di esempio e l'app delle righe: si confronta il foglio, non quello
// che c'è scritto.
//
// Scenario "pronta": relazione.pdf di makePdf(3), il
// foglio di prova stampato fronte e retro e la prima domanda con la risposta.
import { expect, openPrint, settle, test } from "../fixtures";
import { boardParts, expectPartMatches, intersect, WINDOW } from "../aiuti/design";
import { expectStep, printTestSheet, runTitle, testQuestion } from "../aiuti/stampa";

const BOARD = "cp/editor-foglioprova";
/** Regione del catalogo, stampa.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test("cp/editor-foglioprova: il pannello con il foglio di prova stampato, una risposta su due", async ({ page, browser }) => {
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

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-editor-foglioprova-pannello");
});
