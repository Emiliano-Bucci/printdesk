// T10: componi/aggiungi-scansione-fatta-scuro (design/proposte-ux/componi/aggiungi-scansione-fatta-scuro.html, .win 1120 × 720), con la
// tolleranza dello 0,5%. Riferimento: componi-aggiungi-scansione-fatta-scuro.png qui accanto. Resta fuori la pagina sul vetro, che nella
// tavola è disegnata.
import { openCompose, openScan, putOnGlass, scanDialog, scanNow } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { expect, test } from "../fixtures";

test("componi/aggiungi-scansione-fatta-scuro: la scansione arrivata", async ({ page, browser }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openCompose(page);
  await openScan(page);
  await putOnGlass(page, [{ width: 119, height: 166, cx: 65, cy: 90 }]);
  await scanNow(page).click();
  await expect(scanDialog(page).getByRole("status")).toContainText("Bordi trovati");
  await expectComposeParts(page, browser, "aggiungi-scansione-fatta-scuro", ["dialogHead", "dialogSide", "dialogFoot"]);
});
