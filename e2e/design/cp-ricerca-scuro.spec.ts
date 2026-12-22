// T28/AC1: al buio, la Ricerca che trova due stampanti, contro la tavola
// cp/ricerca-scuro (design/proposte-ux/cp/ricerca-scuro.html, .win 1120 × 720).
// Riferimento: cp-ricerca-scuro.png qui accanto (e2e/aiuti/design.ts).
//
// Come cp-ricerca.spec.ts, con il Mac in modo scuro (`colorScheme: "dark"`,
// prefers-color-scheme: l'app segue il Mac). La regione del catalogo
// (docs/design/catalogo/ricerca.md, «Stampanti trovate», tavola scura) è tutta
// la finestra, 0,0,1120,720: si confronta la `.win` intera con la tolleranza
// dell'AC, senza maschere.
//
// L'app nello stato della tavola: lo scenario "cp-ricerca-due" (la OfficeJet a
// 192.168.1.20 con lo scanner e la Brother HL-L2350DW a 192.168.1.77, solo
// stampa), senza stampante salvata, la ricerca finita con «Ho trovato 2
// stampanti», il mouse lontano dalle righe e niente a fuoco. I semafori della
// finestra li disegna macOS, non il browser: si aggiungono dove li mette la
// tavola.
import { expect, openApp, settle, test } from "../fixtures";
import { searchTitle } from "../aiuti/ricerca";
import { boardParts, drawWindowButtons, expectPartMatches, intersect, WINDOW } from "../aiuti/design";

const BOARD = "cp/ricerca-scuro";
/** Regione del catalogo, ricerca.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/ricerca-scuro: al buio, la ricerca trova due stampanti", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { win: ".win" });

  await openApp(page, { scenario: "cp-ricerca-due", savedPrinter: false });
  await expect(searchTitle(page, "Ho trovato 2 stampanti")).toBeVisible();
  await expect(page.getByRole("button", { name: "Usa questa" })).toHaveCount(2);
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.win), "cp-ricerca-scuro-finestra");
});
