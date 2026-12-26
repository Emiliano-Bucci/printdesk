// T9/AC4: la Scrivania con una stampa da riprendere, contro la tavola
// cp/scrivania-ripresa (design/proposte-ux/cp/scrivania-ripresa.html,
// .win 1120 × 720). Riferimento: cp-scrivania-ripresa.png qui accanto
// (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/scrivania.md, «Stampa da
// riprendere») è 0,0,1120,498: barra laterale, barra del titolo con la
// pillola «Pronta · A4 nel vassoio», la fascia blu «relazione.pdf non è
// finita» in cima con «Lascia stare» e «Riprendi dal foglio 2», le tre azioni
// sotto e l'intestazione «Recenti». Si confronta intera, con la tolleranza
// dell'AC.
//
// L'app nello stato della tavola: lo scenario "documenti-stampe-24" all'ora
// PRINTS_NOW (i recenti di "documenti-stampe", «Documenti 24» come la
// tavola), relazione.pdf di makePdf(3) stampato e rifiutato dalla stampante
// al foglio 2 (codice IPP 0x040B), Chiudi per tornare alla Scrivania, il mouse
// lontano. I semafori della finestra li disegna macOS, non il browser: si
// aggiungono dove li mette la tavola.
import { PRINTS_NOW } from "../../src/e2e/scenarios";
import { desk, expect, openApp, pillWord, settle, test } from "../fixtures";
import { printRejectedAtSheet } from "../aiuti/scrivania";
import { boardParts, DESK_ACTIONS, drawWindowButtons, expectAroundActions, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-ripresa";
/** Regione del catalogo, scrivania.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 498 };

test("cp/scrivania-ripresa: stampa da riprendere", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, DESK_ACTIONS);

  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario: "documenti-stampe-24" });
  await expect(pillWord(page)).toHaveText("Pronta");
  await printRejectedAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
  await expect(pillWord(page)).toHaveText("Pronta");
  await expect(desk(page).getByRole("button", { name: "Riprendi dal foglio 2", exact: true })).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectAroundActions(page, browser, board, REGION, "cp-scrivania-ripresa-regione");
});
