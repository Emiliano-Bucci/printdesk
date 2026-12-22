// La leggibilità della pagina Stampante (T34/AC7 e T34/AC8), in chiaro e in
// scuro: un test per ogni voce del catalogo
// (docs/design/catalogo/stampante.md) con `Task scuro: T34`. Come si misura
// sta in e2e/aiuti/leggibilita.ts.
//
// La radice è la pagina Stampante (`main`): la barra laterale e la barra del
// titolo sono del tronco (e2e/leggibilita/tronco.spec.ts). Dove cambia solo un
// elenco, gli stati dei controlli si misurano lì: il resto della pagina è lo
// stesso della voce «Pronta».
import { provaLeggibilita, type Voce } from "../aiuti/leggibilita";
import { maintenanceButton, maintenanceRow, openPrinterPage, printerList, printerMain, printerTitle, technicalRow } from "../aiuti/stampante";
import { expect } from "../fixtures";

/** Le voci con `Task scuro: T34` nel catalogo, con i passi degli spec di design */
const VOCI: Voce[] = [
  {
    voce: "Pronta",
    apri: async (page) => {
      await openPrinterPage(page, "stampante-colore-basso");
      await expect(printerTitle(page, "Pronta")).toBeVisible();
      await expect(printerList(page, "Dalle altre app").getByRole("button", { name: /^Aggiungi\b/ })).toBeVisible();
      return [printerMain(page)];
    },
  },
  {
    voce: "Dettagli tecnici aperti",
    apri: async (page) => {
      await openPrinterPage(page, "stampante-colore-basso");
      await technicalRow(page).click();
      await expect(technicalRow(page)).toHaveAttribute("aria-expanded", "true");
      return [printerList(page, "Collegamento")];
    },
  },
  {
    voce: "A riposo",
    apri: async (page) => {
      await openPrinterPage(page, "stampante-a-riposo");
      await expect(printerTitle(page, "A riposo")).toBeVisible();
      return [printerMain(page)];
    },
  },
  {
    voce: "Non risponde: cosa controllare",
    apri: async (page) => {
      await openPrinterPage(page, "stampante-non-risponde", { savedStatus: "stampante-colore-basso" });
      await expect(printerTitle(page, "Non risponde")).toBeVisible();
      return [printerMain(page)];
    },
  },
  {
    voce: "Conferma della pulizia",
    apri: async (page) => {
      await openPrinterPage(page, "stampante-colore-basso");
      await maintenanceButton(page, "Pulisci").click();
      await expect(maintenanceRow(page, "Pulisci le testine").getByRole("button", { name: "Annulla", exact: true })).toBeVisible();
      return [printerList(page, "Manutenzione")];
    },
  },
  {
    voce: "Pulizia in corso",
    apri: async (page) => {
      await openPrinterPage(page, "stampante-colore-basso");
      await maintenanceButton(page, "Pulisci").click();
      const clean = maintenanceRow(page, "Pulisci le testine");
      await clean.getByRole("button", { name: "Pulisci le testine", exact: true }).click();
      await expect(clean).toContainText("In corso: al massimo");
      return [printerList(page, "Manutenzione")];
    },
  },
];

provaLeggibilita("stampante", VOCI, printerMain);
