// T29/AC4: al buio, il foglio Fotocopia a copia finita, contro la tavola
// cp/fotocopia-finita-scuro (design/proposte-ux/cp/fotocopia-finita-scuro.html,
// .win 1120 × 720). Riferimento: cp-fotocopia-finita-scuro.png qui accanto
// (e2e/aiuti/design.ts).
//
// Come cp-fotocopia-finita.spec.ts, con il Mac in modo scuro
// (`colorScheme: "dark"`). Regione del catalogo
// (docs/design/catalogo/fotocopia.md, «Copia finita», tavola scura): il
// foglio, 680 × 470 a 330,110.
//
// L'app nello stato della tavola: scenario "pronta", 2 copie dal vetro in
// bianco e nero, lavori trattenuti dopo la scansione, poi i lavori liberati e
// la fine della copia: «Sono uscite 2 copie». Il mouse lontano dal foglio.
import { copyTile, expect, holdJobs, openApp, settle, test, zoneWord } from "../fixtures";
import { copySheet, holdWhenScanned, makeCopies, moreCopies } from "../aiuti/fotocopia";
import { boardParts, expectPartMatches, intersect, WINDOW } from "../aiuti/design";

const BOARD = "cp/fotocopia-finita-scuro";
/** Regione del catalogo, fotocopia.md: x,y,larghezza,altezza */
const REGION = { x: 330, y: 110, width: 680, height: 470 };

test.use({ colorScheme: "dark" });

test("cp/fotocopia-finita-scuro: al buio, il foglio a copia finita", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { dlg: ".dlg" });

  await openApp(page, { scenario: "pronta" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  await copyTile(page).click();
  await expect(copySheet(page)).toBeVisible();
  await moreCopies(page).click();
  await expect(makeCopies(page)).toHaveText("Fai 2 copie");
  await holdWhenScanned(page);
  await makeCopies(page).click();
  await expect(copySheet(page).getByText("Copia 1 di 2", { exact: true })).toBeVisible({ timeout: 15_000 });
  await holdJobs(page, false);
  await expect(copySheet(page).getByText("Sono uscite 2 copie", { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await copySheet(page).focus();
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.dlg), "cp-fotocopia-finita-scuro-foglio");
});
