// T8/AC4: la Scrivania quando la stampante non risponde, contro la tavola
// cp/scrivania-nonrisponde (design/proposte-ux/cp/scrivania-nonrisponde.html,
// .win 1120 × 720). Riferimento: cp-scrivania-nonrisponde.png qui accanto
// (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/scrivania.md, «Non
// risponde») è 0,0,1120,446: barra laterale, barra del titolo con la pillola
// «Non risponde · ultimo contatto alle 10.32», la fascia «La stampante non
// risponde» con «Cosa controllare» e «Riprova ora» in cima, le tre azioni
// sotto e l'intestazione «Recenti». Si confronta intera, con la tolleranza
// dell'AC, senza maschere (design.masks è vuoto).
//
// L'app nello stato della tavola: lo scenario "non-risponde-documenti"
// (nessuna stampante in rete, con i 24 documenti della tavola) con
// l'ultimo stato salvato «pronta». L'orologio è fermo alle 10.33 del 15
// dicembre 2026: openApp salva l'ultimo stato un minuto prima, così l'ultimo
// contatto è alle 10.32 come nella tavola. Il mouse lontano. I semafori della
// finestra li disegna macOS, non il browser: si aggiungono dove li mette la
// tavola.
import { desk, expect, openApp, pillWord, settle, test } from "../fixtures";
import { boardParts, DESK_ACTIONS, drawWindowButtons, expectAroundActions, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-nonrisponde";
/** Regione del catalogo, scrivania.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 446 };
/** 10.33 a Roma: l'ultimo contatto salvato da openApp è alle 10.32 */
const NOW = Date.parse("2026-12-15T10:33:00+01:00");

test("cp/scrivania-nonrisponde: la stampante non risponde", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, DESK_ACTIONS);

  await page.clock.setFixedTime(NOW);
  await openApp(page, { scenario: "non-risponde-documenti", savedStatus: "pronta" });
  await expect(pillWord(page)).toHaveText("Non risponde");
  await expect(desk(page).getByRole("region", { name: "La stampante non risponde" })).toBeVisible();
  await expect(desk(page).getByRole("region", { name: "Recenti" }).getByRole("listitem").first()).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectAroundActions(page, browser, board, REGION, "cp-scrivania-nonrisponde-regione");
});
