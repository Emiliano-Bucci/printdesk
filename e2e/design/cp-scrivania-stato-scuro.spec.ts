// T36/AC1: al buio, il riquadro della pillola aperto con la stampante pronta,
// contro la tavola cp/scrivania-stato-scuro
// (design/proposte-ux/cp/scrivania-stato-scuro.html, .win 1120 × 720).
// Riferimento: cp-scrivania-stato-scuro.png qui accanto (e2e/aiuti/design.ts).
//
// Come cp-scrivania-stato.spec.ts, con il Mac in modo scuro
// (`colorScheme: "dark"`, prefers-color-scheme: l'app segue il Mac). La
// regione del catalogo (docs/design/catalogo/sistema.md, «Riquadro dello stato
// aperto», tavola scura) è 0,0,1120,376; dentro si confrontano barra laterale
// (`.side`), barra del titolo con la pillola (`.bar`) e riquadro (`.pop`),
// ognuna con la tolleranza dell'AC. Il contenuto della Scrivania sotto il
// riquadro resta fuori.
//
// L'app nello stato della tavola: lo scenario "documenti" ("pronta", INKS_OK,
// A4, «Documenti 24»); Scrivania, «Pronta», clic sulla pillola, il mouse
// lontano. I semafori della finestra li disegna macOS: si aggiungono dove li
// mette la tavola.
import { expect, openApp, pill, pillPanel, pillPart, pillWord, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, intersect, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-stato-scuro";
/** Regione del catalogo, sistema.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 376 };

test.use({ colorScheme: "dark" });

test("cp/scrivania-stato-scuro: al buio, riquadro dello stato aperto con la stampante pronta", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { side: ".side", bar: ".bar", pop: ".pop" });

  await openApp(page, { scenario: "documenti" });
  await expect(pillWord(page)).toHaveText("Pronta");
  await expect(pillPart(page, "cartridge")).toHaveCount(2);
  await pill(page).click();
  await expect(pillPanel(page)).toBeVisible();
  await expect(pillPanel(page).getByText("80%", { exact: true })).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.side), "cp-scrivania-stato-scuro-barra-laterale");
  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.bar), "cp-scrivania-stato-scuro-barra-del-titolo");
  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.pop), "cp-scrivania-stato-scuro-riquadro");
});
