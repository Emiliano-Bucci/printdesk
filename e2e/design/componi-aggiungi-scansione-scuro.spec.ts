// T10: componi/aggiungi-scansione-scuro (design/proposte-ux/componi/aggiungi-scansione-scuro.html, .win 1120 × 720), con la
// tolleranza dello 0,5%. Riferimento: componi-aggiungi-scansione-scuro.png qui accanto. Il corpo si confronta tutto.
import { openCompose, openScan } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { test } from "../fixtures";

test("componi/aggiungi-scansione-scuro: da dove scansionare", async ({ page, browser }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openCompose(page);
  await openScan(page);
  await expectComposeParts(page, browser, "aggiungi-scansione-scuro", ["dialogHead", "dialogBody", "dialogFoot"]);
});
