// T18: componi/ritaglia-scuro (design/proposte-ux/componi/ritaglia-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-ritaglia-scuro.png qui accanto (e2e/aiuti/design.ts). Restano fuori la foto e il foglio, che nella
// tavola ha un altro ingrandimento; il nome del file nel pannello è quello della tavola.
import { openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { cropPhoto } from "../aiuti/componi-schermate";
import { test } from "../fixtures";

test.use({ colorScheme: "dark" });

test("componi/ritaglia-scuro: il ritaglio di una foto sul foglio", async ({ page, browser }) => {
  await openCompose(page);
  await cropPhoto(page);
  await expectComposeParts(page, browser, "ritaglia-scuro", ["pill", "stripHead", "stripFoot", "tools", "footer", "panel"]);
});
