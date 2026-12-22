// T6/AC4: il riquadro della pillola aperto con la stampante pronta, contro la
// tavola cp/scrivania-stato (design/proposte-ux/cp/scrivania-stato.html,
// .win 1120 × 720). Riferimento: cp-scrivania-stato.png qui accanto
// (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/sistema.md, «Riquadro dello
// stato aperto») è 0,0,1120,376; l'AC la dice fatta di barra del titolo,
// barra laterale e riquadro, e dentro quella regione si confrontano queste
// tre parti, ognuna con la tolleranza dell'AC: la barra laterale (`.side`),
// la barra del titolo con la pillola (`.bar`) e il riquadro (`.pop`), con le
// misure lette dalla tavola. Il contenuto della Scrivania sotto il riquadro
// (Stampa un file, Fotocopia, Scansiona, Recenti) è di T7 e resta fuori.
//
// L'app nello stato della tavola: lo scenario "documenti", cioè "pronta"
// (INKS_OK, A4 nel vassoio) con i 24 documenti di ARCHIVE_24, perché la
// tavola mostra «Documenti 24» nella barra laterale; Scrivania, «Pronta»,
// clic sulla pillola, il mouse lontano. I semafori della finestra li disegna
// macOS, non il browser: si aggiungono dove li mette la tavola.
import { expect, openApp, pill, pillPanel, pillPart, pillWord, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, intersect, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-stato";
/** Regione del catalogo, sistema.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 376 };

test("cp/scrivania-stato: riquadro dello stato aperto con la stampante pronta", async ({ page, browser }) => {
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

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.side), "cp-scrivania-stato-barra-laterale");
  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.bar), "cp-scrivania-stato-barra-del-titolo");
  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.pop), "cp-scrivania-stato-riquadro");
});
