// T10: componi/aggiungi-scansione-fatta (design/proposte-ux/componi/aggiungi-scansione-fatta.html, .win 1120 × 720), con la
// tolleranza dello 0,5%. Riferimento: componi-aggiungi-scansione-fatta.png qui accanto. Resta fuori la pagina sul vetro, che nella
// tavola è disegnata.
import { openCompose, openScan, putOnGlass, scanDialog, scanNow } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { expect, test } from "../fixtures";

test("componi/aggiungi-scansione-fatta: la scansione arrivata", async ({ page, browser }) => {
  await openCompose(page);
  await openScan(page);
  await putOnGlass(page, [{ width: 119, height: 166, cx: 65, cy: 90 }]);
  await scanNow(page).click();
  await expect(scanDialog(page).getByRole("status")).toContainText("Bordi trovati");
  await expectComposeParts(page, browser, "aggiungi-scansione-fatta", ["dialogHead", "dialogSide", "dialogFoot"]);
});
