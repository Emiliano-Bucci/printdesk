// T9/AC5: la Scrivania con la stampante ritrovata a un indirizzo nuovo, contro
// la tavola cp/scrivania-nuovoindirizzo
// (design/proposte-ux/cp/scrivania-nuovoindirizzo.html, .win 1120 × 720).
// Riferimento: cp-scrivania-nuovoindirizzo.png qui accanto (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/scrivania.md, «Nuovo
// indirizzo») è 0,0,1120,446: barra laterale, barra del titolo con la pillola
// «Non risponde · all'indirizzo vecchio», la fascia blu «La stampante ha un
// indirizzo nuovo» in cima con «No, lascia stare» e «Usa il nuovo
// indirizzo», le tre azioni sotto e l'intestazione «Recenti». Si confronta
// intera, con la tolleranza dell'AC.
//
// L'app nello stato della tavola: lo scenario "nuovo-indirizzo-documenti"
// (non risponde al vecchio indirizzo, la ricerca la ritrova a 192.168.1.57
// come nella tavola, i 24 documenti delle tavole) con l'ultimo stato salvato
// «pronta», all'ora PRINTS_NOW, il mouse lontano. I semafori della finestra li
// disegna macOS, non il browser: si aggiungono dove li mette la tavola.
import { PRINTS_NOW } from "../../src/e2e/scenarios";
import { desk, expect, openApp, pillWord, settle, test } from "../fixtures";
import { boardParts, DESK_ACTIONS, drawWindowButtons, expectAroundActions, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-nuovoindirizzo";
/** Regione del catalogo, scrivania.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 446 };

test("cp/scrivania-nuovoindirizzo: la stampante ha un indirizzo nuovo", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, DESK_ACTIONS);

  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario: "nuovo-indirizzo-documenti", savedStatus: "pronta" });
  await expect(pillWord(page)).toHaveText("Non risponde");
  await expect(desk(page).getByRole("button", { name: "Usa il nuovo indirizzo", exact: true })).toBeVisible({
    timeout: 10_000,
  });
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectAroundActions(page, browser, board, REGION, "cp-scrivania-nuovoindirizzo-regione");
});
