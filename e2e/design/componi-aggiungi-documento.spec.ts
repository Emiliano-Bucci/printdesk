// T9: componi/aggiungi-documento (design/proposte-ux/componi/aggiungi-documento.html, .win 1120 × 720), con la
// tolleranza dello 0,5%. Riferimento: componi-aggiungi-documento.png qui accanto. Restano fuori i documenti, che nella
// tavola sono disegnati.
import { addFrom, documentsDialog, openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { expect, test } from "../fixtures";

test("componi/aggiungi-documento: la scelta di un documento salvato", async ({ page, browser }) => {
  await openCompose(page, { scenario: "archivio" });
  await addFrom(page, "Un documento");
  await expect(documentsDialog(page).getByRole("button", { name: /pagine$/ })).toHaveCount(3);
  await expectComposeParts(page, browser, "aggiungi-documento", ["dialogHead", "dialogFoot"]);
});
