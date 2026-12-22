// T7/AC7: la Scrivania mentre si trascina un file, contro la tavola
// cp/scrivania-trascina (design/proposte-ux/cp/scrivania-trascina.html,
// .win 1120 × 720). Riferimento: cp-scrivania-trascina.png qui accanto
// (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/scrivania.md,
// «Trascinamento di un file») è 0,0,1120,376: barra laterale, barra del
// titolo con la pillola e la parte alta della zona di rilascio sopra la
// pagina. Si confronta intera, con la tolleranza dell'AC.
//
// L'app nello stato della tavola: lo scenario "documenti-stampe" all'ora
// PRINTS_NOW, Scrivania, «Pronta», poi `relazione.pdf` trascinato sopra la
// finestra senza lasciarlo (dragenter e dragover con il file, come gli spec
// del trascinamento), il mouse lontano. I semafori della finestra li disegna
// macOS, non il browser: si aggiungono dove li mette la tavola.
import { PRINTS_NOW } from "../../src/e2e/scenarios";
import { desk, expect, makePdf, openApp, settle, test, zoneWord } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";

const BOARD = "cp/scrivania-trascina";
/** Regione del catalogo, scrivania.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 376 };

test("cp/scrivania-trascina: mentre si trascina un file", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario: "documenti-stampe" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  const recents = desk(page).getByRole("region", { name: "Recenti" });
  await expect(recents.getByRole("listitem").first()).toBeVisible();
  for (const img of await recents.locator("img").all()) {
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
  }
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);

  const bytes = [...makePdf(3)];
  await page.evaluate((bytes) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], "relazione.pdf", { type: "application/pdf" }));
    const target = document.querySelector("main") ?? document.body;
    for (const type of ["dragenter", "dragover"]) {
      target.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
    }
  }, bytes);
  await expect(page.getByText("Lascia qui relazione.pdf", { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-scrivania-trascina-regione");
});
