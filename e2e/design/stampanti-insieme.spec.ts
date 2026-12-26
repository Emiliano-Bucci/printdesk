// T27: stampanti/insieme (design/proposte-ux/stampanti/insieme.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: stampanti-insieme.png qui accanto (e2e/aiuti/design.ts). Stato e parti in e2e/aiuti/stampanti-design.ts.
import { expectPrinterBoard } from "../aiuti/stampanti-design";
import { test } from "../fixtures";

test("stampanti/insieme: la fascia della Scrivania", async ({ page, browser }) => {
  await expectPrinterBoard(page, browser, "insieme");
});
