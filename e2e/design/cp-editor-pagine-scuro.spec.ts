// T30/AC3: come cp-editor-pagine.spec.ts, con il Mac in modo scuro, contro la tavola
// cp/editor-pagine-scuro (design/proposte-ux/cp/editor-pagine-scuro.html, .win 1120 × 720). Riferimento:
// cp-editor-pagine-scuro.png qui accanto (e2e/aiuti/design.ts).
import { expect, makePdf, openPrint, settle, test } from "../fixtures";
import { boardParts, expectPartMatches, intersect } from "../aiuti/design";

const BOARD = "cp/editor-pagine-scuro";
/** Regione del catalogo, editor.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/editor-pagine-scuro: al buio, il pannello Stampa con le pagine 1-2 in fronte e retro", async ({ page, browser }) => {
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

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-editor-pagine-scuro-pannello-stampa");
});
