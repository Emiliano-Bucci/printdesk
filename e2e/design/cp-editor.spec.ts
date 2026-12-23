// T12/AC5: la cornice dell'editor con relazione.pdf di 3 pagine e la terza
// esclusa, contro la tavola cp/editor (design/proposte-ux/cp/editor.html,
// .win 1120 × 720). Riferimento: cp-editor.png qui accanto
// (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/editor.md, «Cornice: barra,
// colonna delle pagine e anteprima») è 0,0,1120,96: la striscia in alto,
// sopra le miniature e sopra il foglio, che nella tavola sono disegni e
// nell'app pagine vere. Dentro quella regione si confrontano le parti della
// cornice, ognuna con la tolleranza dell'AC: la barra del titolo (`.bar`,
// Chiudi, il nome, «3 pagine, A4, dal Mac», la pillola), la colonna delle
// pagine (la prima colonna sotto la barra, larga 124 px: «Pagine») e
// l'anteprima (la seconda: la barra con Ritaglia, le rotazioni e
// «Adatta · Reale · Riempi»). Il pannello a destra (`.insp`) è di T13 e
// resta fuori.
//
// L'app nello stato della tavola: scenario "pronta" (INKS_OK, A4 nel
// vassoio), dalla Scrivania Stampa → relazione.pdf di makePdf(3), le
// miniature disegnate, la pagina 3 tolta con la sua casella, il fuoco tolto e
// il mouse lontano. I semafori della finestra li disegna macOS, non il
// browser: si aggiungono dove li mette la tavola.
import { editorTitle, expect, makePdf, openApp, pillWord, printButton, printTile, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, intersect, WINDOW } from "../aiuti/design";

const BOARD = "cp/editor";
/** Regione del catalogo, editor.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 96 };

test("cp/editor: cornice con la colonna delle pagine, la barra e l'anteprima", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {
    bar: ".bar",
    strip: ".win > div:nth-child(3) > div:nth-child(1)",
  });
  // La barra sopra l'anteprima è quella di componi/editor, con «Componi»
  const compose = await boardParts(browser, "componi/editor", { preview: ".win > div:nth-child(3) > div:nth-child(2)" });

  await openApp(page);
  await expect(pillWord(page)).toHaveText("Pronta");
  const chooser = page.waitForEvent("filechooser");
  await printTile(page).click();
  await (await chooser).setFiles({ name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) });
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect(printButton(page)).toBeEnabled({ timeout: 10_000 });

  const strip = page.getByRole("main").getByRole("region", { name: "Pagine" });
  // Le miniature disegnate
  await expect
    .poll(
      () =>
        strip
          .locator("img")
          .evaluateAll((imgs) => imgs.filter((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0).length),
      { timeout: 10_000 },
    )
    .toBe(3);
  await strip.getByRole("checkbox", { name: "Stampa la pagina 3" }).uncheck();
  await expect(strip.getByRole("checkbox", { name: "Stampa la pagina 3" })).not.toBeChecked();

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.bar), "cp-editor-barra-del-titolo");
  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.strip), "cp-editor-colonna-delle-pagine");
  await expectPartMatches(page, browser, compose.png, intersect(REGION, compose.boxes.preview), "cp-editor-barra-dell-anteprima");
});
