// T27: stampanti/aggiungi-scuro (design/proposte-ux/stampanti/aggiungi-scuro.html, .win 1120 × 720), con la tolleranza dello 0,5%.
// Riferimento: stampanti-aggiungi-scuro.png qui accanto (e2e/aiuti/design.ts). Stato e parti in e2e/aiuti/stampanti-design.ts.
import { expectPrinterBoard } from "../aiuti/stampanti-design";
import { test } from "../fixtures";

test.use({ colorScheme: "dark" });

test("stampanti/aggiungi-scuro: la finestra «Aggiungi stampante»", async ({ page, browser }) => {
  await expectPrinterBoard(page, browser, "aggiungi", "-scuro");
});
