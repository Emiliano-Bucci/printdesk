// T31/AC2: al buio, il pannello con la carta finita al foglio 2 di 3, contro la
// tavola cp/editor-pausa-scuro (design/proposte-ux/cp/editor-pausa-scuro.html, .win
// 1120 × 720). Riferimento: cp-editor-pausa-scuro.png qui accanto
// (e2e/aiuti/design.ts).
//
// Regione del catalogo (docs/design/catalogo/stampa.md, «In pausa per la carta»):
// 800,0,320,720. Il confronto prende il pannello (`.insp`), sotto la barra del
// titolo, che è di altri task. Nel foglietto accanto al nome la tavola mostra
// una pagina di esempio e l'app delle righe: si confronta il foglio, non quello
// che c'è scritto.
//
// Come cp-editor-pausa.spec.ts, con il Mac in modo scuro (`colorScheme: "dark"`).
import { expect, holdJobs, openApp, pillWord, setScenario, settle, test } from "../fixtures";
import { boardParts, expectPartMatches, intersect, WINDOW } from "../aiuti/design";
import { printHeldAtSheet } from "../aiuti/scrivania";
import { expectStep, runTitle } from "../aiuti/stampa";

const BOARD = "cp/editor-pausa-scuro";
/** Regione del catalogo, stampa.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/editor-pausa-scuro: al buio, il pannello con la carta finita al foglio 2 di 3", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { insp: ".insp" });

  await openApp(page);
  await expect(pillWord(page)).toHaveText("Pronta");
  await printHeldAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
  await expectStep(page, "Pagine pronte", "fatto", "3 di 3");
  await setScenario(page, "carta-finita-in-stampa");
  await expect(runTitle(page, "Stampa in pausa")).toBeVisible({ timeout: 5_000 });
  await expectStep(page, "Fogli usciti", "fermo", "In pausa: 1 di 3");

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(400, WINDOW.height - 200);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-editor-pausa-scuro-pannello");

  await holdJobs(page, false);
});
