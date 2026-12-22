// T29/AC2: al buio, il foglio Fotocopia dall'alimentatore vuoto, contro la
// tavola cp/fotocopia-alimentatore-scuro
// (design/proposte-ux/cp/fotocopia-alimentatore-scuro.html, .win 1120 × 720).
// Riferimento: cp-fotocopia-alimentatore-scuro.png qui accanto
// (e2e/aiuti/design.ts).
//
// Come cp-fotocopia-alimentatore.spec.ts, con il Mac in modo scuro
// (`colorScheme: "dark"`). Regione del catalogo
// (docs/design/catalogo/fotocopia.md, «Dall'alimentatore vuoto», tavola
// scura): il foglio, 680 × 470 a 330,110.
//
// L'app nello stato della tavola: lo scenario "alimentatore-vuoto" (`adf:
// "empty"`), clic su Fotocopia, «Dall'alimentatore», 1 copia in bianco e
// nero, la fascia ambra dell'alimentatore vuoto sopra i pulsanti e «Fai 1
// copia» spento; il mouse lontano dal foglio.
import { copyTile, expect, openApp, settle, test, zoneWord } from "../fixtures";
import { copySheet, copySource, makeCopies } from "../aiuti/fotocopia";
import { boardParts, expectPartMatches, intersect, WINDOW } from "../aiuti/design";

const BOARD = "cp/fotocopia-alimentatore-scuro";
/** Regione del catalogo, fotocopia.md: x,y,larghezza,altezza */
const REGION = { x: 330, y: 110, width: 680, height: 470 };

test.use({ colorScheme: "dark" });

test("cp/fotocopia-alimentatore-scuro: al buio, il foglio dall'alimentatore vuoto", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { dlg: ".dlg" });

  await openApp(page, { scenario: "alimentatore-vuoto" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  await copyTile(page).click();
  await expect(copySheet(page)).toBeVisible();
  await copySource(page, "Dall'alimentatore").click();
  await expect(copySource(page, "Dall'alimentatore")).toHaveAttribute("aria-pressed", "true");
  await expect(copySheet(page).getByText("L'alimentatore è vuoto: metti i fogli a faccia in su.", { exact: true })).toBeVisible({
    timeout: 10_000,
  });
  await expect(makeCopies(page)).toHaveText("Fai 1 copia");
  await expect(makeCopies(page)).toBeDisabled();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  // Il focus resta nel foglio, senza l'anello sul pulsante premuto: la tavola non lo disegna
  await copySheet(page).focus();
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.dlg), "cp-fotocopia-alimentatore-scuro-foglio");
});
