// T18: componi/ritagliata (design/proposte-ux/componi/ritagliata.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-ritagliata.png qui accanto (e2e/aiuti/design.ts). Restano fuori la foto e il foglio, che nella
// tavola ha un altro ingrandimento, con il nome del file.
import { openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { cropPhoto } from "../aiuti/componi-schermate";
import { test } from "../fixtures";

test("componi/ritagliata: una foto ritagliata, scelta", async ({ page, browser }) => {
  await openCompose(page);
  await cropPhoto(page, true);
  await expectComposeParts(page, browser, "ritagliata", ["pill", "stripHead", "stripFoot", "tools", "footer", "tabs", "fields"]);
});
