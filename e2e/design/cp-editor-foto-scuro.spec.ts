// T30/AC2: come cp-editor-foto.spec.ts, con il Mac in modo scuro, contro la tavola
// cp/editor-foto-scuro (design/proposte-ux/cp/editor-foto-scuro.html, .win 1120 × 720). Riferimento:
// cp-editor-foto-scuro.png qui accanto (e2e/aiuti/design.ts).
import { expect, makePng, openPrint, settle, test } from "../fixtures";
import { boardParts, expectPartMatches, intersect } from "../aiuti/design";

const BOARD = "cp/editor-foto-scuro";
/** Regione del catalogo, editor.md: x,y,larghezza,altezza */
const REGION = { x: 800, y: 0, width: 320, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/editor-foto-scuro: al buio, il pannello Stampa con il preset Foto", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, { insp: ".insp" });

  await openPrint(page, {
    scenario: "foto-senza-bordi",
    file: { name: "foto-mare.png", mimeType: "image/png", buffer: makePng(1600, 1200) },
  });
  const panel = page.getByRole("complementary", { name: "Pannello" });
  await panel.getByRole("button", { name: /^Foto\b/ }).click();
  await expect(panel.getByRole("button", { name: /^Foto\b/ })).toHaveAttribute("aria-pressed", "true");
  // Le carte senza bordi arrivate: si può stampare
  await expect(panel.getByRole("button", { name: "Stampa la foto", exact: true })).toBeEnabled({ timeout: 10_000 });

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(400, 700);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);

  await expectPartMatches(page, browser, board.png, intersect(REGION, board.boxes.insp), "cp-editor-foto-scuro-pannello-stampa");
});
