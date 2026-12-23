// T18: componi/ritagliata-scuro (design/proposte-ux/componi/ritagliata-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-ritagliata-scuro.png qui accanto (e2e/aiuti/design.ts). Restano fuori la foto e il foglio, che nella
// tavola ha un altro ingrandimento, con il nome del file.
import { openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { cropPhoto } from "../aiuti/componi-schermate";
import { test } from "../fixtures";

test.use({ colorScheme: "dark" });

test("componi/ritagliata-scuro: una foto ritagliata, scelta", async ({ page, browser }) => {
  await openCompose(page);
  await cropPhoto(page, true);
  await expectComposeParts(page, browser, "ritagliata-scuro", ["pill", "stripHead", "stripFoot", "tools", "footer", "tabs", "fields"]);
});
