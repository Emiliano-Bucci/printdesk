// T10: componi/aggiungi-scansione-fatta (design/proposte-ux/componi/aggiungi-scansione-fatta.html, .win 1120 × 720), con la
// tolleranza dello 0,5%. Riferimento: componi-aggiungi-scansione-fatta.png qui accanto. Resta fuori la pagina sul vetro, che nella
// tavola è disegnata.
import { openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { scanSheet } from "../aiuti/componi-schermate";
import { test } from "../fixtures";

test("componi/aggiungi-scansione-fatta: la scansione arrivata", async ({ page, browser }) => {
  await openCompose(page);
  await scanSheet(page);
  await expectComposeParts(page, browser, "aggiungi-scansione-fatta", ["dialogHead", "dialogSide", "dialogFoot"]);
});
