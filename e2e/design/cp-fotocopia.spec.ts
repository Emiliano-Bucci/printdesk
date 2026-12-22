// T11/AC6: il foglio Fotocopia dal vetro, 2 copie, bianco e nero, contro la
// tavola cp/fotocopia (design/proposte-ux/cp/fotocopia.html, .win 1120 × 720).
// Riferimento: cp-fotocopia.png qui accanto (e2e/aiuti/design.ts).
//
// Regione del catalogo (docs/design/catalogo/fotocopia.md, «Dal vetro»): il
// foglio, 680 × 470 a 330,110. Dietro il velo ci sono le miniature dei
// recenti, che l'app rende dai file: restano fuori.
//
// L'app nello stato della tavola: lo scenario "pronta" (carta A4), clic su
// Fotocopia nella Scrivania, una copia in più (2 copie), dal vetro e in
// bianco e nero come all'apertura, il mouse lontano dal foglio.
import { copyTile, expect, openApp, settle, test, zoneWord } from "../fixtures";
import { copySheet, copySource, makeCopies, moreCopies } from "../aiuti/fotocopia";
import { boardParts, expectPartMatches, intersect, WINDOW } from "../aiuti/design";

const BOARD = "cp/fotocopia";
/** Regione del catalogo, fotocopia.md: x,y,larghezza,altezza */
const REGION = { x: 330, y: 110, width: 680, height: 470 };

test("cp/fotocopia: il foglio dal vetro con 2 copie in bianco e nero", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { dlg: ".dlg" });

  await openApp(page, { scenario: "pronta" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  await copyTile(page).click();
  await expect(copySheet(page)).toBeVisible();
  await moreCopies(page).click();
  await expect(makeCopies(page)).toHaveText("Fai 2 copie");
  await expect(copySource(page, "Dal vetro")).toHaveAttribute("aria-pressed", "true");
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  // Il focus resta nel foglio, senza l'anello sul pulsante premuto: la tavola non lo disegna
  await copySheet(page).focus();
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.dlg), "cp-fotocopia-foglio");
});
