// T9: componi/aggiungi-pdf-scuro (design/proposte-ux/componi/aggiungi-pdf-scuro.html, .win 1120 × 720), con la tolleranza dello
// 0,5%. Riferimento: componi-aggiungi-pdf-scuro.png qui accanto. Restano fuori le pagine, che nella tavola sono disegnate.
import { composeInput, openCompose, pagesDialog } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { expect, makePdf, test } from "../fixtures";

test("componi/aggiungi-pdf-scuro: due pagine scelte su sei", async ({ page, browser }) => {
  await page.emulateMedia({ colorScheme: "dark" });  await openCompose(page);
  await composeInput(page).setInputFiles({ name: "ricette.pdf", mimeType: "application/pdf", buffer: makePdf(6) });
  for (const n of [2, 5]) await pagesDialog(page).getByRole("checkbox", { name: `Pagina ${n}` }).click();
  await expect(pagesDialog(page)).toContainText("2 pagine scelte su 6");
  await expectComposeParts(page, browser, "aggiungi-pdf-scuro", ["dialogHead", "dialogFoot"]);
});
