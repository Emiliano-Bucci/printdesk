// T27: stampanti/pagina-scuro (design/proposte-ux/stampanti/pagina-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: stampanti-pagina-scuro.png qui accanto (e2e/aiuti/design.ts). Stato e parti in e2e/aiuti/stampanti-design.ts.
import { expectPrinterBoard } from "../aiuti/stampanti-design";
import { test } from "../fixtures";

test.use({ colorScheme: "dark" });

test("stampanti/pagina-scuro: la pagina Stampanti", async ({ page, browser }) => {
  await expectPrinterBoard(page, browser, "pagina", "-scuro");
});
