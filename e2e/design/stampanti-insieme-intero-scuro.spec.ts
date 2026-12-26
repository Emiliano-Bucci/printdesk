// T27: stampanti/insieme-intero-scuro (design/proposte-ux/stampanti/insieme-intero-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: stampanti-insieme-intero-scuro.png qui accanto (e2e/aiuti/design.ts). Stato e parti in e2e/aiuti/stampanti-design.ts.
import { expectPrinterBoard } from "../aiuti/stampanti-design";
import { test } from "../fixtures";

test.use({ colorScheme: "dark" });

test("stampanti/insieme-intero-scuro: a schermo intero le voci salgono", async ({ page, browser }) => {
  await expectPrinterBoard(page, browser, "insieme-intero", "-scuro");
});
