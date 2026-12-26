// T27: stampanti/insieme-intero (design/proposte-ux/stampanti/insieme-intero.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: stampanti-insieme-intero.png qui accanto (e2e/aiuti/design.ts). Stato e parti in e2e/aiuti/stampanti-design.ts.
import { expectPrinterBoard } from "../aiuti/stampanti-design";
import { test } from "../fixtures";

test("stampanti/insieme-intero: a schermo intero le voci salgono", async ({ page, browser }) => {
  await expectPrinterBoard(page, browser, "insieme-intero");
});
