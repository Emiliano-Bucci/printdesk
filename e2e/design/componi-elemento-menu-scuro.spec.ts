// T29 di docs/plans/barra-foglio.md: componi/elemento-menu-scuro (design/proposte-ux/componi/elemento-menu-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-elemento-menu-scuro.png qui accanto (e2e/aiuti/design.ts). Si confronta il riquadro: il foglio nella tavola è disegnato.
import { elementDots, openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { choosePhoto } from "../aiuti/componi-schermate";
import { expect, test } from "../fixtures";

test.use({ colorScheme: "dark" });

test("componi/elemento-menu-scuro: il menu di un elemento", async ({ page, browser }) => {
  await openCompose(page);
  await choosePhoto(page);
  await elementDots(page).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await expectComposeParts(page, browser, "elemento-menu-scuro", ["menu"]);
});
