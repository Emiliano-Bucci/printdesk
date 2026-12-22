// T10: componi/aggiungi-scansione (design/proposte-ux/componi/aggiungi-scansione.html, .win 1120 × 720), con la
// tolleranza dello 0,5%. Riferimento: componi-aggiungi-scansione.png qui accanto. Il corpo si confronta tutto.
import { openCompose, openScan } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { test } from "../fixtures";

test("componi/aggiungi-scansione: da dove scansionare", async ({ page, browser }) => {
  await openCompose(page);
  await openScan(page);
  await expectComposeParts(page, browser, "aggiungi-scansione", ["dialogHead", "dialogBody", "dialogFoot"]);
});
