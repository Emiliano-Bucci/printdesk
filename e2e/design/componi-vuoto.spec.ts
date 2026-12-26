// T7: componi/vuoto (design/proposte-ux/componi/vuoto.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-vuoto.png qui accanto (e2e/aiuti/design.ts).
import { openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { test } from "../fixtures";

test("componi/vuoto: il foglio vuoto, la colonna dei fogli e il pannello", async ({ page, browser }) => {
  await openCompose(page);
  await expectComposeParts(page, browser, "vuoto", ["bar", "nav", "strip", "stage", "panel"]);
});
