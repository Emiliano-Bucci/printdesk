// T33/AC6: al buio, Documenti al primo uso con l'archivio vuoto, contro la
// tavola cp/documenti-vuoti-scuro
// (design/proposte-ux/cp/documenti-vuoti-scuro.html, .win 1120 × 720).
// Riferimento: cp-documenti-vuoti-scuro.png qui accanto (e2e/aiuti/design.ts).
//
// Come cp-documenti-vuoti.spec.ts, con il Mac in modo scuro
// (`colorScheme: "dark"`). La regione del catalogo
// (docs/design/catalogo/documenti.md, «Al primo uso», tavola scura) è tutta la
// finestra, 0,0,1120,720: si confronta tutta, con la tolleranza dell'AC. I
// semafori della finestra si aggiungono dove li mette la tavola.
//
// L'app nello stato della tavola: lo scenario "pronta" (nessun documento),
// Documenti, il mouse lontano.
import { expect, openSection, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";

const BOARD = "cp/documenti-vuoti-scuro";
/** Regione del catalogo, documenti.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/documenti-vuoti-scuro: al buio, l'archivio vuoto", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await openSection(page, "Documenti");
  const main = page.getByRole("main");
  await expect(main.getByText("Qui finisce tutto quello che fai con PrintDesk", { exact: true })).toBeVisible();
  await expect(main.getByRole("button", { name: "Scansiona un foglio", exact: true })).toBeVisible();
  await page.mouse.move(WINDOW.width - 20, 8);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-documenti-vuoti-scuro-finestra");
});
