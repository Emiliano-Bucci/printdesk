// T8/AC3: la Scrivania con la carta finita durante una stampa, contro la
// tavola cp/scrivania-cartafinita (design/proposte-ux/cp/scrivania-cartafinita.html,
// .win 1120 × 720). Riferimento: cp-scrivania-cartafinita.png qui accanto
// (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/scrivania.md, «Carta
// finita») è 0,0,1120,470: barra laterale, barra del titolo con la pillola
// «Serve carta · relazione.pdf in pausa al foglio 2», la fascia rossa «Carta
// finita» in cima, le tre azioni sotto e l'intestazione «Recenti». Con la
// fascia i recenti scendono e la regione si allunga, così le miniature restano
// fuori. Si confronta intera, con la tolleranza dell'AC.
//
// L'app nello stato della tavola: lo scenario "documenti-stampe-24" all'ora
// PRINTS_NOW (i recenti di "documenti-stampe", «Documenti 24» come la tavola),
// relazione.pdf di makePdf(3) stampato e fermato al foglio 2, poi la carta
// finita (scenario "carta-finita", motivo media-empty), Chiudi per tornare
// alla Scrivania, il mouse lontano. I semafori della finestra li disegna
// macOS, non il browser: si aggiungono dove li mette la tavola.
import { PRINTS_NOW } from "../../src/e2e/scenarios";
import { desk, expect, goTo, openApp, pillWord, setScenario, settle, test } from "../fixtures";
import { printHeldAtSheet } from "../aiuti/scrivania";
import { boardParts, DESK_ACTIONS, drawWindowButtons, expectAroundActions, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-cartafinita";
/** Regione del catalogo, scrivania.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 470 };

test("cp/scrivania-cartafinita: carta finita durante una stampa", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, DESK_ACTIONS);

  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario: "documenti-stampe-24" });
  await expect(pillWord(page)).toHaveText("Pronta");
  await printHeldAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
  await setScenario(page, "carta-finita");
  await goTo(page, "Scrivania");
  await expect(pillWord(page)).toHaveText("Serve carta", { timeout: 5_000 });
  await expect(desk(page).getByRole("alert", { name: "Carta finita" })).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectAroundActions(page, browser, board, REGION, "cp-scrivania-cartafinita-regione");
});
