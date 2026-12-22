// La leggibilità di Salva, Condividi e del ritaglio (T37/AC4 e T37/AC5), in
// chiaro e in scuro: un test per ogni voce del catalogo
// (docs/design/catalogo/salva.md e ritaglio.md) con `Task scuro: T37`. Come si
// misura sta in e2e/aiuti/leggibilita.ts.
//
// I testi si leggono in tutta la finestra. Per Salva e Condividi gli stati dei
// controlli si guardano nella colonna del pannello (la barra e l'anteprima sono
// dell'editor, T30). La voce Salva si guarda anche con «Sostituisci» scelto,
// che ha l'avviso rosso e il formato spento, e tutte e due con l'errore sopra
// il pulsante.
import type { Page } from "@playwright/test";
import { provaLeggibilita, type Voce } from "../aiuti/leggibilita";
import { crookedSheet, cropSizeTag, openCrop, whiteOnWhite } from "../aiuti/ritaglio";
import { apriCondividi, apriSalva, pannello, scheda } from "../aiuti/salva";
import { expect, openPrint } from "../fixtures";

/** Sostituisci scelto, e la sostituzione non riuscita */
async function sostituisciConErrore(page: Page) {
  await apriSalva(page);
  await page.evaluate(() => {
    window.__e2e.replacePagesError = { kind: "archive", message: "non c'è più spazio sul disco" };
  });
  const salva = scheda(page, "Salva");
  await salva.getByRole("button", { name: "Sostituisci", exact: true }).click();
  await salva.getByRole("button", { name: "Sostituisci in Documenti", exact: true }).click();
  await expect(salva.getByRole("alert")).toBeVisible({ timeout: 30_000 });
}

/** La condivisione non riuscita */
async function condividiConErrore(page: Page) {
  await apriCondividi(page);
  await page.evaluate(() => {
    window.__e2e.shareError = { kind: "unsupported", message: "la condivisione non è disponibile qui" };
  });
  await scheda(page, "Condividi").getByRole("button", { name: "Condividi", exact: true }).click();
  await expect(scheda(page, "Condividi").getByRole("alert")).toBeVisible({ timeout: 30_000 });
}

const poi = (apri: (page: Page) => Promise<void>) => async (page: Page) => {
  await apri(page);
  return [pannello(page)];
};

const VOCI: Voce[] = [
  { voce: "Pannello Salva", apri: [poi(apriSalva), poi(sostituisciConErrore)] },
  { voce: "Pannello Condividi", apri: [poi(apriCondividi), poi(condividiConErrore)] },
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
