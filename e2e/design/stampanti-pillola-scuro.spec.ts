// T27: stampanti/pillola-scuro (design/proposte-ux/stampanti/pillola-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: stampanti-pillola-scuro.png qui accanto (e2e/aiuti/design.ts). Stato e parti in e2e/aiuti/stampanti-design.ts.
import { expectPrinterBoard } from "../aiuti/stampanti-design";
import { test } from "../fixtures";

test.use({ colorScheme: "dark" });

test("stampanti/pillola-scuro: la pillola aperta: quella in uso, l'inchiostro e «Passa a»", async ({ page, browser }) => {
  await expectPrinterBoard(page, browser, "pillola", "-scuro");
});
