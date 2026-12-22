// T29/AC3: al buio, il foglio Fotocopia mentre stampa la copia 1 di 2, contro
// la tavola cp/fotocopia-incorso-scuro
// (design/proposte-ux/cp/fotocopia-incorso-scuro.html, .win 1120 × 720).
// Riferimento: cp-fotocopia-incorso-scuro.png qui accanto
// (e2e/aiuti/design.ts).
//
// Come cp-fotocopia-incorso.spec.ts, con il Mac in modo scuro
// (`colorScheme: "dark"`). Regione del catalogo
// (docs/design/catalogo/fotocopia.md, «Copia in corso», tavola scura): il
// foglio, 680 × 470 a 330,110. La pillola «copia 1 di 2» sta fuori.
//
// L'app nello stato della tavola: lo scenario "pronta" (carta A4), Fotocopia,
// 2 copie dal vetro in bianco e nero, «Fai 2 copie»; finita la scansione i
// lavori si trattengono, così la stampa resta alla copia 1 di 2. Il mouse
// lontano dal foglio.
import { copyTile, expect, holdJobs, openApp, settle, test, zoneWord } from "../fixtures";
import { COPY_TEXT, copySheet, holdWhenScanned, makeCopies, moreCopies } from "../aiuti/fotocopia";
import { boardParts, expectPartMatches, intersect, WINDOW } from "../aiuti/design";

const BOARD = "cp/fotocopia-incorso-scuro";
/** Regione del catalogo, fotocopia.md: x,y,larghezza,altezza */
const REGION = { x: 330, y: 110, width: 680, height: 470 };

test.use({ colorScheme: "dark" });

test("cp/fotocopia-incorso-scuro: al buio, il foglio mentre stampa la copia 1 di 2", async ({ page, browser }) => {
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
  await expect(copySheet(page).getByText(COPY_TEXT.canClose, { exact: true })).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await copySheet(page).focus();
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.dlg), "cp-fotocopia-incorso-scuro-foglio");

  await holdJobs(page, false);
});
