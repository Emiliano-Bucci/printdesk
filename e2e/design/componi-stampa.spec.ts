// T7: componi/stampa (design/proposte-ux/componi/stampa.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-stampa.png qui accanto (e2e/aiuti/design.ts).
// Restano fuori il contenuto dei fogli, che nella tavola è disegnato, e il nome del documento con «salvato» (T12).
import { openCompose, sheetThumbs } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { twoSheets } from "../aiuti/componi-schermate";
import { expect, test } from "../fixtures";

test("componi/stampa: due fogli, niente di scelto", async ({ page, browser }) => {
  await openCompose(page);
  await twoSheets(page);
  await expect(sheetThumbs(page).locator("img")).toHaveCount(2);
  await expectComposeParts(page, browser, "stampa", ["pill", "stripHead", "stripFoot", "tools", "footer", "panel"]);
});
