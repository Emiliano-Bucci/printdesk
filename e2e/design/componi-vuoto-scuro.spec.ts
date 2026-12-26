// T7: componi/vuoto-scuro (design/proposte-ux/componi/vuoto-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-vuoto-scuro.png qui accanto (e2e/aiuti/design.ts).
import { openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { test } from "../fixtures";

test.use({ colorScheme: "dark" });

test("componi/vuoto-scuro: il foglio vuoto, la colonna dei fogli e il pannello", async ({ page, browser }) => {
  await openCompose(page);
  await expectComposeParts(page, browser, "vuoto-scuro", ["bar", "nav", "strip", "stage", "panel"]);
});
