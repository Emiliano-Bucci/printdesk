// T6/AC5: il riquadro della pillola aperto durante una stampa, contro la
// tavola cp/scrivania-instampa (design/proposte-ux/cp/scrivania-instampa.html,
// .win 1120 × 720). Riferimento: cp-scrivania-instampa.png qui accanto
// (e2e/aiuti/design.ts).
//
// Regione del catalogo (docs/design/catalogo/sistema.md, «Riquadro durante
// una stampa»): 0,0,1120,376, confrontata come in cp-scrivania-stato.spec.ts
// nelle sue tre parti (barra laterale, barra del titolo con la pillola e la
// sua barra di avanzamento, riquadro con la riga del lavoro). Il contenuto
// della Scrivania sotto il riquadro è di T7 e resta fuori.
//
// L'app nello stato della tavola: lo scenario "documenti" ("pronta" con i 24
// documenti di ARCHIVE_24, «Documenti 24» come nella tavola), relazione.pdf
// di makePdf(3) stampato e fermato al foglio 2 di 3 (i lavori si trattengono
// appena la pillola dice «foglio 2 di 3»), Chiudi per tornare alla Scrivania,
// clic sulla pillola, il mouse lontano. I semafori della finestra li disegna
// macOS, non il browser: si aggiungono dove li mette la tavola.
import {
  expect,
  goTo,
  holdJobs,
  makePdf,
  openApp,
  pill,
  pillDetail,
  pillPanel,
  pillWord,
  printButton,
  printTile,
  settle,
  test,
} from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, intersect, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-instampa";
/** Regione del catalogo, sistema.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 376 };

test("cp/scrivania-instampa: riquadro dello stato aperto durante una stampa", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { side: ".side", bar: ".bar", pop: ".pop" });

  await openApp(page, { scenario: "documenti" });
  await expect(pillWord(page)).toHaveText("Pronta");
  const chooser = page.waitForEvent("filechooser");
  await printTile(page).click();
  await (await chooser).setFiles({ name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) });
  await expect(printButton(page)).toBeEnabled({ timeout: 10_000 });
  // Trattiene i lavori nel fotogramma in cui la pillola arriva al foglio 2:
  // la stampa resta lì, come nella tavola
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const detail = document.querySelector('button[aria-label^="Stato della stampante"] [data-part="detail"]');
      if (detail?.textContent !== "foglio 2 di 3") return;
      window.__e2e.hold(true);
      observer.disconnect();
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await printButton(page).click();
  await expect(pillDetail(page)).toHaveText("foglio 2 di 3", { timeout: 15_000 });
  await expect(pillWord(page)).toHaveText("Stampa relazione.pdf");

  await goTo(page, "Scrivania");
  await expect(pillDetail(page)).toHaveText("foglio 2 di 3");
  await pill(page).click();
  await expect(pillPanel(page)).toBeVisible();
  await expect(pillPanel(page)).toContainText("relazione.pdf");
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.side), "cp-scrivania-instampa-barra-laterale");
  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.bar), "cp-scrivania-instampa-barra-del-titolo");
  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.pop), "cp-scrivania-instampa-riquadro");

  await holdJobs(page, false);
});
