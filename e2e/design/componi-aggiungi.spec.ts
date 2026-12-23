// T9: componi/aggiungi (design/proposte-ux/componi/aggiungi.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-aggiungi.png qui accanto (e2e/aiuti/design.ts).
import { openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { openAddMenu } from "../aiuti/componi-schermate";
import { test } from "../fixtures";

test("componi/aggiungi: il menu Aggiungi aperto", async ({ page, browser }) => {
  await openCompose(page);
  await openAddMenu(page);
  await expectComposeParts(page, browser, "aggiungi", ["menu"]);
});
