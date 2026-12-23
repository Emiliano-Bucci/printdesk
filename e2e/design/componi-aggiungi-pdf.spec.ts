// T9: componi/aggiungi-pdf (design/proposte-ux/componi/aggiungi-pdf.html, .win 1120 × 720), con la tolleranza dello
// 0,5%. Riferimento: componi-aggiungi-pdf.png qui accanto. Restano fuori le pagine, che nella tavola sono disegnate.
import { openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { askPages } from "../aiuti/componi-schermate";
import { test } from "../fixtures";

test("componi/aggiungi-pdf: due pagine scelte su sei", async ({ page, browser }) => {
  await openCompose(page);
  await askPages(page);
  await expectComposeParts(page, browser, "aggiungi-pdf", ["dialogHead", "dialogFoot"]);
});
