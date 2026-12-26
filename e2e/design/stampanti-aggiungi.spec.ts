// T27: stampanti/aggiungi (design/proposte-ux/stampanti/aggiungi.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: stampanti-aggiungi.png qui accanto (e2e/aiuti/design.ts). Stato e parti in e2e/aiuti/stampanti-design.ts.
import { expectPrinterBoard } from "../aiuti/stampanti-design";
import { test } from "../fixtures";

test("stampanti/aggiungi: la finestra «Aggiungi stampante»", async ({ page, browser }) => {
  await expectPrinterBoard(page, browser, "aggiungi");
});
