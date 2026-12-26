// T30 di docs/plans/barra-foglio.md: recenti/menu-scuro (design/proposte-ux/recenti/menu-scuro.html, .win 1120 × 720), con la
// tolleranza dello 0,5%. Riferimento: recenti-menu-scuro.png qui accanto (e2e/aiuti/design.ts). Si confronta il menu: le
// schede sotto le confronta recenti-b.spec.ts.
import { PRINTS_NOW } from "../../src/e2e/scenarios";
import { boardParts, expectPartMatches, WINDOW } from "../aiuti/design";
import { expect, openApp, settle, test } from "../fixtures";

test.use({ colorScheme: "dark" });

test("recenti/menu-scuro: il menu di una stampa", async ({ page, browser }) => {
  const board = await boardParts(browser, "recenti/menu-scuro", { menu: ".mn" });
  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario: "documenti-stampe" });
  await page.getByRole("region", { name: "Recenti" }).getByRole("button", { name: /^Azioni per/ }).first().click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
  await expectPartMatches(page, browser, board.png, board.boxes.menu, "recenti-menu-scuro-menu");
});
