// T7: componi/stampa-scuro (design/proposte-ux/componi/stampa-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: componi-stampa-scuro.png qui accanto (e2e/aiuti/design.ts).
// Restano fuori il contenuto dei fogli, che nella tavola è disegnato, e il nome del documento con «salvato» (T12).
import { composeInput, expectDrawn, openCompose, PHOTO, sheetStrip, sheetThumbs } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { expect, test } from "../fixtures";

test.use({ colorScheme: "dark" });

test("componi/stampa-scuro: due fogli, niente di scelto", async ({ page, browser }) => {
  await openCompose(page);
  await composeInput(page).setInputFiles([PHOTO, PHOTO, PHOTO]);
  await expectDrawn(page, 3);
  await sheetStrip(page).getByRole("button", { name: "Foglio", exact: true }).click();
  await composeInput(page).setInputFiles(PHOTO);
  await expectDrawn(page, 1);
  await sheetThumbs(page).first().click();
  await expectDrawn(page, 3);
  await expect(sheetThumbs(page).locator("img")).toHaveCount(2);
  await expectComposeParts(page, browser, "stampa-scuro", ["pill", "stripHead", "stripFoot", "tools", "footer", "panel"]);
});
