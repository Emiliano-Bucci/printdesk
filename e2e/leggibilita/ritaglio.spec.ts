// La leggibilità del ritaglio (T37/AC4 e T37/AC5, la parte del ritaglio), in
// chiaro e in scuro: un test per ogni voce del catalogo
// (docs/design/catalogo/ritaglio.md) con `Task scuro: T37`. Come si misura sta
// in e2e/aiuti/leggibilita.ts. Salva e Condividi hanno le loro voci a parte.
import { crookedSheet, cropSizeTag, openCrop, whiteOnWhite } from "../aiuti/ritaglio";
import { provaLeggibilita, type Voce } from "../aiuti/leggibilita";
import { expect, openPrint } from "../fixtures";

const VOCI: Voce[] = [
  {
    voce: "Bordi trovati",
    apri: [
      async (page) => {
        await openPrint(page, { file: crookedSheet() });
        await openCrop(page);
        return [page.getByRole("main")];
      },
      // Il riquadro delle misure aperto: dei controlli si guardano solo i suoi, gli altri sono sopra
      async (page) => {
        await openPrint(page, { file: crookedSheet() });
        await openCrop(page);
        await cropSizeTag(page).click();
        const dialog = page.getByRole("dialog", { name: "Misure del ritaglio" });
        await expect(dialog).toBeVisible();
        return [dialog];
      },
    ],
  },
  {
    voce: "Bordi non trovati",
    apri: async (page) => {
      await openPrint(page, { file: whiteOnWhite() });
      await openCrop(page);
      return [page.getByRole("main")];
    },
  },
];

provaLeggibilita("salva e ritaglio", VOCI, (page) => page.getByRole("main"));
