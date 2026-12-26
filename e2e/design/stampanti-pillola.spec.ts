// T27: stampanti/pillola (design/proposte-ux/stampanti/pillola.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: stampanti-pillola.png qui accanto (e2e/aiuti/design.ts). Stato e parti in e2e/aiuti/stampanti-design.ts.
import { expectPrinterBoard } from "../aiuti/stampanti-design";
import { test } from "../fixtures";

test("stampanti/pillola: la pillola aperta: quella in uso, l'inchiostro e «Passa a»", async ({ page, browser }) => {
  await expectPrinterBoard(page, browser, "pillola");
});
