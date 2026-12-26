// T30 di docs/plans/barra-foglio.md: componi/elimina-scuro (design/proposte-ux/componi/elimina-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-elimina-scuro.png qui accanto (e2e/aiuti/design.ts). Si confronta il riquadro: il foglio nella tavola è disegnato.
import { barButton, openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { choosePhoto } from "../aiuti/componi-schermate";
import { expect, test } from "../fixtures";

test.use({ colorScheme: "dark" });

test("componi/elimina-scuro: Elimina chiede prima", async ({ page, browser }) => {
  await openCompose(page);
  await choosePhoto(page);
  await barButton(page, "Elimina").click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expectComposeParts(page, browser, "elimina-scuro", ["menu"]);
});
