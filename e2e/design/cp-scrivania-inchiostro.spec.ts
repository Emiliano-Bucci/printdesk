// T9/AC3: la Scrivania con il colore al 12%, contro la tavola
// cp/scrivania-inchiostro (design/proposte-ux/cp/scrivania-inchiostro.html,
// .win 1120 × 720). Riferimento: cp-scrivania-inchiostro.png qui accanto
// (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/scrivania.md, «Inchiostro in
// esaurimento») è 0,0,1120,498: barra laterale, barra del titolo con la
// pillola «Pronta · colore al 12%», la fascia ambra «Colore quasi finito» in
// cima, le tre azioni sotto e l'intestazione «Recenti».
// Si confronta intera, con la tolleranza dell'AC.
//
// L'app nello stato della tavola: lo scenario "inchiostro-basso-documenti"
// (INKS_LOW, motivo marker-supply-low, i 24 documenti delle tavole) all'ora
// PRINTS_NOW, il mouse lontano. I semafori della finestra li disegna macOS,
// non il browser: si aggiungono dove li mette la tavola.
import { PRINTS_NOW } from "../../src/e2e/scenarios";
import { desk, expect, openApp, pillWord, settle, test } from "../fixtures";
import { boardParts, DESK_ACTIONS, drawWindowButtons, expectAroundActions, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-inchiostro";
/** Regione del catalogo, scrivania.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 498 };

test("cp/scrivania-inchiostro: colore al 12%", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, DESK_ACTIONS);

  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario: "inchiostro-basso-documenti" });
  await expect(pillWord(page)).toHaveText("Pronta");
  await expect(desk(page).getByRole("region", { name: "Colore quasi finito" })).toBeVisible({ timeout: 10_000 });
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectAroundActions(page, browser, board, REGION, "cp-scrivania-inchiostro-regione");
});
