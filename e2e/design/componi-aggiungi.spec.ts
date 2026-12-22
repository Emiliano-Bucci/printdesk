// T9: componi/aggiungi (design/proposte-ux/componi/aggiungi.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-aggiungi.png qui accanto (e2e/aiuti/design.ts).
import { addButton, openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { expect, test } from "../fixtures";

test("componi/aggiungi: il menu Aggiungi aperto", async ({ page, browser }) => {
  await openCompose(page);
  await addButton(page).click();
  await expect(page.getByRole("menuitem")).toHaveCount(3);
  await expectComposeParts(page, browser, "aggiungi", ["menu"]);
});
