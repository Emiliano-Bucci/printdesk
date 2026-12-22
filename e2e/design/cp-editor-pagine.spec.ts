// T13/AC10: il pannello Stampa con le pagine 1-2 scelte e il fronte e retro
// acceso, contro la tavola cp/editor-pagine
// (design/proposte-ux/cp/editor-pagine.html, .win 1120 × 720). Riferimento:
// cp-editor-pagine.png qui accanto (e2e/aiuti/design.ts).
//
// La regione del catalogo (docs/design/catalogo/editor.md, «Scegliere le
// pagine e fronte e retro») è 800,0,320,720: la colonna del pannello, dalla
// barra del titolo in giù (`.insp` nella tavola).
//
// L'app nello stato della tavola: scenario "pronta" (INKS_OK: nero 80,
// colore 70), relazione.pdf di makePdf(3), Pagine «Scegli» con `1-2`, Fronte
// e retro acceso, il fuoco sul campo delle pagine (come nella tavola) e il
// mouse sull'anteprima.
import { expect, makePdf, openPrint, settle, test } from "../fixtures";
import { boardParts, expectPartMatches, intersect } from "../aiuti/design";

const BOARD = "cp/editor-pagine";
/** Regione del catalogo, editor.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test("cp/editor-pagine: pannello Stampa con le pagine 1-2 in fronte e retro", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { insp: ".insp" });

  await openPrint(page, { file: { name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) } });
  const panel = page.getByRole("complementary", { name: "Pannello" });
  await panel.getByRole("group", { name: "Pagine", exact: true }).getByRole("button", { name: "Scegli", exact: true }).click();
  await panel.getByRole("textbox", { name: "Quali pagine" }).fill("1-2");
  await panel.getByRole("switch", { name: "Fronte e retro" }).click();
  await expect(panel.getByRole("switch", { name: "Fronte e retro" })).toHaveAttribute("aria-checked", "true");
  await expect(panel.getByRole("button", { name: "Stampa i fronti (1° giro)", exact: true })).toBeEnabled({ timeout: 10_000 });

  // Nella tavola il campo delle pagine ha il fuoco (l'anello verde pino)
  await panel.getByRole("textbox", { name: "Quali pagine" }).focus();
  await page.mouse.move(400, 700);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-editor-pagine-pannello-stampa");
});
