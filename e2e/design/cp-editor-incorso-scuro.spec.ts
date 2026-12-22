// T31/AC1: al buio, il pannello con la stampa ferma al foglio 2 di 3, contro la
// tavola cp/editor-incorso-scuro (design/proposte-ux/cp/editor-incorso-scuro.html, .win
// 1120 × 720). Riferimento: cp-editor-incorso-scuro.png qui accanto
// (e2e/aiuti/design.ts).
//
// Regione del catalogo (docs/design/catalogo/stampa.md, «Stampa in corso»):
// 800,0,320,720. Il confronto prende il pannello (`.insp`), sotto la barra del
// titolo, che è di altri task. Nel foglietto accanto al nome la tavola mostra
// una pagina di esempio e l'app delle righe: si confronta il foglio, non quello
// che c'è scritto.
//
// Come cp-editor-incorso.spec.ts, con il Mac in modo scuro (`colorScheme: "dark"`).
import { expect, holdJobs, openApp, pillWord, settle, test } from "../fixtures";
import { boardParts, expectPartMatches, intersect, WINDOW } from "../aiuti/design";
import { printHeldAtSheet } from "../aiuti/scrivania";
import { expectStep, runTitle } from "../aiuti/stampa";

const BOARD = "cp/editor-incorso-scuro";
/** Regione del catalogo, stampa.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/editor-incorso-scuro: al buio, il pannello con la stampa ferma al foglio 2 di 3", async ({ page, browser }) => {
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

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-editor-incorso-scuro-pannello");

  await holdJobs(page, false);
});
