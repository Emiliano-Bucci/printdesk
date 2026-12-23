// T10: componi/aggiungi-scansione-fatta-scuro (design/proposte-ux/componi/aggiungi-scansione-fatta-scuro.html, .win 1120 × 720), con la
// tolleranza dello 0,5%. Riferimento: componi-aggiungi-scansione-fatta-scuro.png qui accanto. Resta fuori la pagina sul vetro, che nella
// tavola è disegnata.
import { openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { scanSheet } from "../aiuti/componi-schermate";
import { test } from "../fixtures";

test("componi/aggiungi-scansione-fatta-scuro: la scansione arrivata", async ({ page, browser }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openCompose(page);
  await scanSheet(page);
  await expectComposeParts(page, browser, "aggiungi-scansione-fatta-scuro", ["dialogHead", "dialogSide", "dialogFoot"]);
});
