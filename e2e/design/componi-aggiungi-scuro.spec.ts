// T9: componi/aggiungi-scuro (design/proposte-ux/componi/aggiungi-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-aggiungi-scuro.png qui accanto (e2e/aiuti/design.ts).
import { addButton, openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { expect, test } from "../fixtures";

test("componi/aggiungi-scuro: il menu Aggiungi aperto", async ({ page, browser }) => {
  await page.emulateMedia({ colorScheme: "dark" });  await openCompose(page);
  await addButton(page).click();
  await expect(page.getByRole("menuitem")).toHaveCount(3);
  await expectComposeParts(page, browser, "aggiungi-scuro", ["menu"]);
});
