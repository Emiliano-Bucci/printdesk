// T30/AC1: come cp-editor.spec.ts, con il Mac in modo scuro, contro la tavola
// cp/editor-scuro (design/proposte-ux/cp/editor-scuro.html, .win 1120 × 720). Riferimento:
// cp-editor-scuro.png qui accanto (e2e/aiuti/design.ts).
// Qui stanno insieme le due voci del catalogo con questa tavola: la cornice
// (cp-editor.spec.ts) e il pannello (cp-editor-pannello.spec.ts).
import { editorTitle, expect, makePdf, openApp, pillWord, printButton, printTile, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, intersect } from "../aiuti/design";

const BOARD = "cp/editor-scuro";
/** Le regioni del catalogo, editor.md: la cornice e il pannello Stampa (x,y,larghezza,altezza) */
const REGION = { x: 0, y: 0, width: 1120, height: 96 };
const PANEL_REGION = { x: 800, y: 0, width: 320, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/editor-scuro: al buio, la cornice e il pannello Stampa con il preset Documento", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {
    bar: ".bar",
    strip: ".win > div:nth-child(3) > div:nth-child(1)",
    insp: ".insp",
  });
  // La barra sopra l'anteprima è quella di componi/editor, con «Componi»
  const compose = await boardParts(browser, "componi/editor-scuro", { preview: ".win > div:nth-child(3) > div:nth-child(2)" });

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
  // Sul tavolo, fuori dalle parti confrontate
  await page.mouse.move(400, 700);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.bar), "cp-editor-scuro-barra-del-titolo");
  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.strip), "cp-editor-scuro-colonna-delle-pagine");
  await expectPartMatches(page, browser, compose.png, intersect(REGION, compose.boxes.preview), "cp-editor-scuro-barra-dell-anteprima");
  await expectPartMatches(page, browser, board.png, intersect(PANEL_REGION, board.boxes.insp), "cp-editor-scuro-pannello-stampa");
});
