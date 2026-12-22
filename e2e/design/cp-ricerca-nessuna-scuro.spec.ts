// T28/AC2: al buio, la Ricerca che non trova niente, con l'indirizzo scritto a
// mano che non risponde, contro la tavola cp/ricerca-nessuna-scuro
// (design/proposte-ux/cp/ricerca-nessuna-scuro.html, .win 1120 × 720).
// Riferimento: cp-ricerca-nessuna-scuro.png qui accanto (e2e/aiuti/design.ts).
//
// Come cp-ricerca-nessuna.spec.ts, con il Mac in modo scuro
// (`colorScheme: "dark"`). La regione del catalogo
// (docs/design/catalogo/ricerca.md, «Nessuna stampante e indirizzo a mano»,
// tavola scura) è tutta la finestra, 0,0,1120,720: si confronta la `.win`
// intera con la tolleranza dell'AC, senza maschere.
//
// L'app nello stato della tavola: lo scenario "cp-ricerca-nessuna" (nessuna
// stampante in rete, la stampante non risponde), senza stampante salvata;
// «Non ho trovato stampanti», `192.168.1.20` scritto nel campo, Collega, e
// l'errore sotto il campo. Poi il mouse lontano e niente a fuoco, come nella
// tavola. I semafori della finestra li disegna macOS, non il browser: si
// aggiungono dove li mette la tavola.
import { expect, openApp, settle, test } from "../fixtures";
import { addressField, connect, noAnswer, searchTitle } from "../aiuti/ricerca";
import { boardParts, drawWindowButtons, expectPartMatches, intersect, WINDOW } from "../aiuti/design";

const BOARD = "cp/ricerca-nessuna-scuro";
/** Regione del catalogo, ricerca.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 720 };
const ADDRESS = "192.168.1.20";

test.use({ colorScheme: "dark" });

test("cp/ricerca-nessuna-scuro: al buio, nessuna stampante e l'indirizzo che non risponde", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { win: ".win" });

  await openApp(page, { scenario: "cp-ricerca-nessuna", savedPrinter: false });
  await expect(searchTitle(page, "Non ho trovato stampanti")).toBeVisible();
  await addressField(page).fill(ADDRESS);
  await connect(page).click();
  await expect(page.getByText(noAnswer(ADDRESS), { exact: true })).toBeVisible();
  await expect(connect(page)).toBeEnabled();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.win), "cp-ricerca-nessuna-scuro-finestra");
});
