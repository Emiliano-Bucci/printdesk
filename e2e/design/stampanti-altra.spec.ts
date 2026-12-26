// T27: stampanti/altra (design/proposte-ux/stampanti/altra.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: stampanti-altra.png qui accanto (e2e/aiuti/design.ts). Stato e parti in e2e/aiuti/stampanti-design.ts.
import { expectPrinterBoard } from "../aiuti/stampanti-design";
import { test } from "../fixtures";

test("stampanti/altra: un'altra stampante in uso, con cartucce senza stima", async ({ page, browser }) => {
  await expectPrinterBoard(page, browser, "altra");
});
