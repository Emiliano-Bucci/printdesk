// T8: componi/fuori-area-scuro (design/proposte-ux/componi/fuori-area-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-fuori-area-scuro.png qui accanto (e2e/aiuti/design.ts). Restano fuori la foto, che nella tavola è
// disegnata, con il suo nome, e il foglio, che nella tavola ha un altro ingrandimento.
// La barra degli strumenti non si confronta qui: ha in più «Ritaglia» (T18 di docs/plans/ritaglio-foglio.md), che questa
// tavola non ha. La confronta componi-ritagliata-scuro.spec.ts.
import { openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { photoOutside } from "../aiuti/componi-schermate";
import { test } from "../fixtures";

test.use({ colorScheme: "dark" });

test("componi/fuori-area-scuro: l'elemento esce a destra", async ({ page, browser }) => {
  await openCompose(page);
  await photoOutside(page);
  await expectComposeParts(page, browser, "fuori-area-scuro", ["band", "footer", "tabs", "fields"]);
});
