// T9: componi/aggiungi-documento (design/proposte-ux/componi/aggiungi-documento.html, .win 1120 × 720), con la
// tolleranza dello 0,5%. Riferimento: componi-aggiungi-documento.png qui accanto. Restano fuori i documenti, che nella
// tavola sono disegnati.
import { openCompose } from "../aiuti/componi";
import { expectComposeParts } from "../aiuti/componi-design";
import { askDocument } from "../aiuti/componi-schermate";
import { test } from "../fixtures";

test("componi/aggiungi-documento: la scelta di un documento salvato", async ({ page, browser }) => {
  await openCompose(page, { scenario: "archivio" });
  await askDocument(page);
  await expectComposeParts(page, browser, "aggiungi-documento", ["dialogHead", "dialogFoot"]);
});
