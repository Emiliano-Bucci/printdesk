// T27: stampanti/insieme-scuro (design/proposte-ux/stampanti/insieme-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: stampanti-insieme-scuro.png qui accanto (e2e/aiuti/design.ts). Stato e parti in e2e/aiuti/stampanti-design.ts.
import { expectPrinterBoard } from "../aiuti/stampanti-design";
import { test } from "../fixtures";

test.use({ colorScheme: "dark" });

test("stampanti/insieme-scuro: la fascia della Scrivania", async ({ page, browser }) => {
  await expectPrinterBoard(page, browser, "insieme", "-scuro");
});
