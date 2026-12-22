// T31/AC3: al buio, il pannello con due fogli da girare, contro la
// tavola cp/editor-girafogli-scuro (design/proposte-ux/cp/editor-girafogli-scuro.html, .win
// 1120 × 720). Riferimento: cp-editor-girafogli-scuro.png qui accanto
// (e2e/aiuti/design.ts).
//
// Regione del catalogo (docs/design/catalogo/stampa.md, «Gira i fogli»):
// 800,0,320,720. Il confronto prende il pannello (`.insp`), sotto la barra del
// titolo, che è di altri task. Nel foglietto accanto al nome la tavola mostra
// una pagina di esempio e l'app delle righe: si confronta il foglio, non quello
// che c'è scritto.
//
// Come cp-editor-girafogli.spec.ts, con il Mac in modo scuro (`colorScheme: "dark"`).
import { expect, openMoreOptions, openPrint, optionSwitch, printButton, settle, test } from "../fixtures";
import { boardParts, expectPartMatches, intersect, WINDOW } from "../aiuti/design";
import { expectStep, runTitle, turnTitle } from "../aiuti/stampa";

const BOARD = "cp/editor-girafogli-scuro";
/** Regione del catalogo, stampa.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/editor-girafogli-scuro: al buio, il pannello con due fogli da girare", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { insp: ".insp" });

  await openPrint(page);
  await openMoreOptions(page);
  await optionSwitch(page, "Fronte e retro").click();
  await printButton(page).click();
  await expect(turnTitle(page)).toBeVisible({ timeout: 15_000 });
  await expect(runTitle(page, "Fronte e retro")).toBeVisible();
  await expectStep(page, "Gira i fogli", "in corso", "Aspetto te");

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(400, WINDOW.height - 200);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-editor-girafogli-scuro-pannello");
});
