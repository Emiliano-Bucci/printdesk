// T27: stampanti/pagina (design/proposte-ux/stampanti/pagina.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: stampanti-pagina.png qui accanto (e2e/aiuti/design.ts). Stato e parti in e2e/aiuti/stampanti-design.ts.
import { expectPrinterBoard } from "../aiuti/stampanti-design";
import { test } from "../fixtures";

test("stampanti/pagina: la pagina Stampanti", async ({ page, browser }) => {
  await expectPrinterBoard(page, browser, "pagina");
});
