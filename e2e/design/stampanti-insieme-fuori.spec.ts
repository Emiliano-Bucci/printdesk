// T27: stampanti/insieme-fuori (design/proposte-ux/stampanti/insieme-fuori.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: stampanti-insieme-fuori.png qui accanto (e2e/aiuti/design.ts). Stato e parti in e2e/aiuti/stampanti-design.ts.
import { expectPrinterBoard } from "../aiuti/stampanti-design";
import { test } from "../fixtures";

test("stampanti/insieme-fuori: quella in uso non risponde e ce n'è un'altra", async ({ page, browser }) => {
  await expectPrinterBoard(page, browser, "insieme-fuori");
});
