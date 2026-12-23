// T18: componi/ritaglia (design/proposte-ux/componi/ritaglia.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-ritaglia.png qui accanto (e2e/aiuti/design.ts). Restano fuori la foto e il foglio, che nella
// tavola ha un altro ingrandimento; il nome del file nel pannello è quello della tavola.
import { openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { cropPhoto } from "../aiuti/componi-schermate";
import { test } from "../fixtures";

test("componi/ritaglia: il ritaglio di una foto sul foglio", async ({ page, browser }) => {
  await openCompose(page);
  await cropPhoto(page);
  await expectComposeParts(page, browser, "ritaglia", ["pill", "stripHead", "stripFoot", "tools", "footer", "panel"]);
});
