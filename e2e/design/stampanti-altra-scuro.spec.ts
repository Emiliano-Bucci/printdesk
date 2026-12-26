// T27: stampanti/altra-scuro (design/proposte-ux/stampanti/altra-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: stampanti-altra-scuro.png qui accanto (e2e/aiuti/design.ts). Stato e parti in e2e/aiuti/stampanti-design.ts.
import { expectPrinterBoard } from "../aiuti/stampanti-design";
import { test } from "../fixtures";

test.use({ colorScheme: "dark" });

test("stampanti/altra-scuro: un'altra stampante in uso, con cartucce senza stima", async ({ page, browser }) => {
  await expectPrinterBoard(page, browser, "altra", "-scuro");
});
