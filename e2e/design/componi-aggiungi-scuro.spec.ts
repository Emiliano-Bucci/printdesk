// T9: componi/aggiungi-scuro (design/proposte-ux/componi/aggiungi-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-aggiungi-scuro.png qui accanto (e2e/aiuti/design.ts).
import { openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { openAddMenu } from "../aiuti/componi-schermate";
import { test } from "../fixtures";

test("componi/aggiungi-scuro: il menu Aggiungi aperto", async ({ page, browser }) => {
  await page.emulateMedia({ colorScheme: "dark" });  await openCompose(page);
  await openAddMenu(page);
  await expectComposeParts(page, browser, "aggiungi-scuro", ["menu"]);
});
