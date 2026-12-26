// T29 di docs/plans/barra-foglio.md: componi/fogli-menu (design/proposte-ux/componi/fogli-menu.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-fogli-menu.png qui accanto (e2e/aiuti/design.ts). Si confronta il riquadro: il foglio nella tavola è disegnato.
import { sheetDots, openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { twoSheets } from "../aiuti/componi-schermate";
import { expect, test } from "../fixtures";

test("componi/fogli-menu: il menu di un foglio", async ({ page, browser }) => {
  await openCompose(page);
  await twoSheets(page);
  await sheetDots(page, 1).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await expectComposeParts(page, browser, "fogli-menu", ["menu"]);
});
