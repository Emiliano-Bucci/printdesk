// La leggibilità della Scrivania senza fasce (T26/AC4 e T26/AC5), in chiaro e
// in scuro: un test per ogni voce del catalogo
// (docs/design/catalogo/scrivania.md) con `Task scuro: T26`. Come si misura
// sta in e2e/aiuti/leggibilita.ts.
//
// La radice è il `main` della Scrivania: la barra laterale e la barra del
// titolo sono del tronco (e2e/leggibilita/tronco.spec.ts).
import { PRINTS_NOW } from "../../src/e2e/scenarios";
import { provaLeggibilita, type Voce } from "../aiuti/leggibilita";
import { desk, dragFileOver } from "../aiuti/scrivania";
import { expect, openApp, pillWord } from "../fixtures";

const VOCI: Voce[] = [
  {
    voce: "Con i recenti",
    apri: async (page) => {
      await page.clock.setFixedTime(PRINTS_NOW);
      await openApp(page, { scenario: "documenti-stampe" });
      await expect(pillWord(page)).toHaveText("Pronta");
      await expect(desk(page).getByRole("region", { name: "Recenti" }).getByRole("listitem").first()).toBeVisible();
      return [desk(page)];
    },
  },
  {
    voce: "Al primo uso, senza recenti",
    apri: async (page) => {
      await openApp(page, { scenario: "pronta" });
      await expect(pillWord(page)).toHaveText("Pronta");
      return [desk(page)];
    },
  },
  {
    voce: "Trascinamento di un file",
    apri: async (page) => {
      await page.clock.setFixedTime(PRINTS_NOW);
      await openApp(page, { scenario: "documenti-stampe" });
      await expect(pillWord(page)).toHaveText("Pronta");
      await dragFileOver(page, "relazione.pdf");
      await expect(page.getByText("Lascia qui relazione.pdf", { exact: true })).toBeVisible();
      // Il velo non ha controlli, e quelli sotto non si raggiungono finché si trascina
      return [];
    },
  },
];

provaLeggibilita("scrivania", VOCI, desk);
